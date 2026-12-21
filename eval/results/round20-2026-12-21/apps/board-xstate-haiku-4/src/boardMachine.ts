import { enqueueActions, setup } from "xstate";
import {
  addCard,
  addItem,
  archiveCard,
  fetchCards,
  fetchChecklist,
  moveCard,
  renameCard,
  toggleItem,
} from "./api.js";
import type { Card, Column, Item } from "./api.js";
import { request, type RequestInput, type Settled } from "./request";

export const COLUMNS: Column[] = ["todo", "doing", "done"];
export const TITLES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

type ColData = { cards: Card[] | null; error: string | null; loadedAt: number };

/** A board write the user has made and the page shows until the server's answer has been folded in. */
type Overlay =
  | { kind: "move"; key: number; cardId: number; to: Column; index: number; acceptedAt: number | null }
  | { kind: "add"; key: number; title: string; id: number | null; acceptedAt: number | null }
  | { kind: "rename"; key: number; cardId: number; title: string; acceptedAt: number | null }
  | { kind: "archive"; key: number; cardId: number; acceptedAt: number | null };

type ItemOverlay =
  | { kind: "toggle"; key: number; itemId: number; done: boolean }
  | { kind: "add"; key: number; text: string; id: number | null };

export type Checklist = {
  cardId: number;
  startedAt: number;
  items: Item[] | null;
  error: string | null;
  overlays: ItemOverlay[];
};

export type Ctx = {
  clock: number;
  cols: Record<Column, ColData>;
  overlays: Overlay[];
  selected: number | null;
  checklist: Checklist | null;
  errors: { move: string | null; add: string | null; rename: string | null; archive: string | null; item: string | null };
};

export type Ev =
  | { type: "retry"; column: Column }
  | { type: "select"; id: number }
  | { type: "move"; id: number; dir: "left" | "right" | "up" | "down" }
  | { type: "addCard"; title: string }
  | { type: "rename"; title: string }
  | { type: "archive" }
  | { type: "toggleItem"; itemId: number }
  | { type: "addItem"; text: string }
  | Settled;

export type VCard = { rowKey: string; id: number | null; title: string; done: number; total: number };
export type View = Record<Column, VCard[] | null>;
export type VItem = { rowKey: string; id: number | null; text: string; done: boolean };

const emptyCol: ColData = { cards: null, error: null, loadedAt: 0 };
const initialCtx: Ctx = {
  clock: 0,
  cols: { todo: emptyCol, doing: emptyCol, done: emptyCol },
  overlays: [],
  selected: null,
  checklist: null,
  errors: { move: null, add: null, rename: null, archive: null, item: null },
};

// ---- derived views -------------------------------------------------------

/** The checklist with its overlays (toggles, adds) applied; null while it has not loaded. */
export function itemsView(cl: Checklist): VItem[] | null {
  if (!cl.items) return null;
  const list: VItem[] = cl.items.map((i) => ({ rowKey: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
  for (const o of cl.overlays) {
    if (o.kind === "toggle") {
      const it = list.find((i) => i.id === o.itemId);
      if (it) it.done = o.done;
    } else {
      list.push({ rowKey: `p${o.key}`, id: o.id, text: o.text, done: false });
    }
  }
  return list;
}

function countsFor(ctx: Ctx, card: Card): { done: number; total: number } {
  const cl = ctx.checklist;
  if (cl && cl.cardId === card.id && cl.items) {
    const items = itemsView(cl) ?? [];
    return { done: items.filter((i) => i.done).length, total: items.length };
  }
  return { done: card.done, total: card.total };
}

/** The three columns as the user should see them: the server's last answer with the user's writes on top. */
export function computeView(ctx: Ctx): View {
  const view: View = { todo: null, doing: null, done: null };
  for (const c of COLUMNS) {
    const cards = ctx.cols[c].cards;
    view[c] = cards
      ? cards.map((card) => {
          const k = countsFor(ctx, card);
          return { rowKey: `c${card.id}`, id: card.id, title: card.title, done: k.done, total: k.total };
        })
      : null;
  }
  for (const o of ctx.overlays) {
    if (o.kind === "add") {
      view.todo?.push({
        rowKey: `a${o.key}`,
        id: o.id,
        title: o.title,
        done: 0,
        total: 0,
      });
      continue;
    }
    const loc = locate(view, o.cardId);
    if (!loc) continue;
    if (o.kind === "archive") {
      loc.list.splice(loc.index, 1);
    } else if (o.kind === "rename") {
      loc.list[loc.index] = { ...loc.list[loc.index], title: o.title };
    } else {
      const [card] = loc.list.splice(loc.index, 1);
      const to = view[o.to];
      if (to) to.splice(Math.min(Math.max(o.index, 0), to.length), 0, card);
    }
  }
  return view;
}

export function locate(view: View, id: number): { column: Column; index: number; list: VCard[]; card: VCard } | null {
  for (const c of COLUMNS) {
    const list = view[c];
    const index = list ? list.findIndex((x) => x.id === id) : -1;
    if (list && index >= 0) return { column: c, index, list, card: list[index] };
  }
  return null;
}

// ---- state transitions --------------------------------------------------

type Plan = { ctx: Ctx; reqs: RequestInput[] };

function columnReq(column: Column, startedAt: number): RequestInput {
  return { reqId: `col-${column}-${startedAt}`, tag: { kind: "column", column, startedAt }, run: () => fetchCards(column) };
}

function reloadAll(startedAt: number): RequestInput[] {
  return COLUMNS.map((c) => columnReq(c, startedAt));
}

function opReq(kind: "move" | "add" | "rename" | "archive" | "toggle" | "addItem", key: number, run: () => Promise<unknown>): RequestInput {
  return { reqId: `${kind}-${key}`, tag: { kind, key }, run };
}

/** Overlays the server has answered for, and that a reload started after their acceptance has since loaded, are folded in. */
function dropFolded(overlays: Overlay[], cols: Record<Column, ColData>): Overlay[] {
  const floor = Math.min(...COLUMNS.map((c) => cols[c].loadedAt));
  return overlays.filter((o) => o.acceptedAt === null || o.acceptedAt > floor);
}

export function startPlan(ctx: Ctx): Plan {
  const n = ctx.clock + 1;
  return { ctx: { ...ctx, clock: n }, reqs: reloadAll(n) };
}

export function step(ctx: Ctx, ev: Ev): Plan {
  const keep: Plan = { ctx, reqs: [] };
  switch (ev.type) {
    case "retry": {
      const col = ctx.cols[ev.column];
      if (col.cards !== null || col.error === null) return keep;
      const n = ctx.clock + 1;
      return {
        ctx: { ...ctx, clock: n, cols: { ...ctx.cols, [ev.column]: { ...col, error: null } } },
        reqs: [columnReq(ev.column, n)],
      };
    }

    case "select": {
      if (ctx.selected === ev.id) return keep;
      const n = ctx.clock + 1;
      return {
        ctx: {
          ...ctx,
          clock: n,
          selected: ev.id,
          checklist: { cardId: ev.id, startedAt: n, items: null, error: null, overlays: [] },
          errors: { ...ctx.errors, rename: null, item: null },
        },
        reqs: [{ reqId: `checklist-${n}`, tag: { kind: "checklist", cardId: ev.id, startedAt: n }, run: () => fetchChecklist(ev.id) }],
      };
    }

    case "move": {
      const v = computeView(ctx);
      const loc = locate(v, ev.id);
      if (!loc) return keep;
      const ci = COLUMNS.indexOf(loc.column);
      let to: { column: Column; index: number } | null = null;
      // indexes count only cards the server knows about; a card still being added is not on the server yet
      const serverCount = (c: Column) => (v[c] ?? []).filter((x) => x.id !== null).length;
      const prev = loc.list[loc.index - 1];
      const next = loc.list[loc.index + 1];
      if (ev.dir === "left" && ci > 0) to = { column: COLUMNS[ci - 1], index: serverCount(COLUMNS[ci - 1]) };
      if (ev.dir === "right" && ci < COLUMNS.length - 1) to = { column: COLUMNS[ci + 1], index: serverCount(COLUMNS[ci + 1]) };
      if (ev.dir === "up" && prev && prev.id !== null) to = { column: loc.column, index: loc.index - 1 };
      if (ev.dir === "down" && next && next.id !== null) to = { column: loc.column, index: loc.index + 1 };
      if (!to) return keep;
      if (to.column === "doing" && loc.column !== "doing" && (v.doing?.length ?? 0) >= WIP_LIMIT) return keep;
      const n = ctx.clock + 1;
      const target = to;
      return {
        ctx: {
          ...ctx,
          clock: n,
          overlays: [...ctx.overlays, { kind: "move", key: n, cardId: ev.id, to: target.column, index: target.index, acceptedAt: null }],
          errors: { ...ctx.errors, move: null },
        },
        reqs: [opReq("move", n, () => moveCard(ev.id, target.column, target.index))],
      };
    }

    case "addCard": {
      const title = ev.title.trim();
      if (!title || ctx.cols.todo.cards === null) return keep;
      const n = ctx.clock + 1;
      return {
        ctx: {
          ...ctx,
          clock: n,
          overlays: [...ctx.overlays, { kind: "add", key: n, title, id: null, acceptedAt: null }],
          errors: { ...ctx.errors, add: null },
        },
        reqs: [opReq("add", n, () => addCard("todo", title))],
      };
    }

    case "rename": {
      const title = ev.title.trim();
      const id = ctx.selected;
      if (id === null || !title) return keep;
      const n = ctx.clock + 1;
      return {
        ctx: {
          ...ctx,
          clock: n,
          overlays: [...ctx.overlays, { kind: "rename", key: n, cardId: id, title, acceptedAt: null }],
          errors: { ...ctx.errors, rename: null },
        },
        reqs: [opReq("rename", n, () => renameCard(id, title))],
      };
    }

    case "archive": {
      const id = ctx.selected;
      if (id === null) return keep;
      const n = ctx.clock + 1;
      return {
        ctx: {
          ...ctx,
          clock: n,
          selected: null,
          checklist: null,
          overlays: [...ctx.overlays, { kind: "archive", key: n, cardId: id, acceptedAt: null }],
          errors: { ...ctx.errors, archive: null },
        },
        reqs: [opReq("archive", n, () => archiveCard(id))],
      };
    }

    case "toggleItem": {
      const cl = ctx.checklist;
      if (!cl || !cl.items) return keep;
      const item = (itemsView(cl) ?? []).find((i) => i.id === ev.itemId);
      if (!item || item.id === null) return keep;
      const n = ctx.clock + 1;
      const done = !item.done;
      const itemId = item.id;
      return {
        ctx: {
          ...ctx,
          clock: n,
          checklist: { ...cl, overlays: [...cl.overlays, { kind: "toggle", key: n, itemId, done }] },
          errors: { ...ctx.errors, item: null },
        },
        reqs: [opReq("toggle", n, () => toggleItem(cl.cardId, itemId, done))],
      };
    }

    case "addItem": {
      const cl = ctx.checklist;
      const text = ev.text.trim();
      if (!cl || !cl.items || !text) return keep;
      const n = ctx.clock + 1;
      return {
        ctx: {
          ...ctx,
          clock: n,
          checklist: { ...cl, overlays: [...cl.overlays, { kind: "add", key: n, text, id: null }] },
          errors: { ...ctx.errors, item: null },
        },
        reqs: [opReq("addItem", n, () => addItem(cl.cardId, text))],
      };
    }

    case "settled":
      return settle(ctx, ev);
  }
}

function settle(ctx: Ctx, ev: Settled): Plan {
  const keep: Plan = { ctx, reqs: [] };
  const tag = ev.tag;

  if (tag.kind === "column") {
    const col = ctx.cols[tag.column];
    if (tag.startedAt <= col.loadedAt) return keep;
    let next: ColData | null = null;
    if (ev.ok) next = { cards: ev.value as Card[], error: null, loadedAt: tag.startedAt };
    else if (col.cards === null) next = { ...col, error: ev.message };
    if (!next) return keep;
    const cols = { ...ctx.cols, [tag.column]: next };
    return { ctx: { ...ctx, cols, overlays: dropFolded(ctx.overlays, cols) }, reqs: [] };
  }

  if (tag.kind === "checklist") {
    const cl = ctx.checklist;
    if (!cl || cl.cardId !== tag.cardId || cl.startedAt !== tag.startedAt) return keep;
    const checklist: Checklist = ev.ok
      ? { ...cl, items: ev.value as Item[], error: null }
      : { ...cl, error: ev.message };
    return { ctx: { ...ctx, checklist }, reqs: [] };
  }

  if (tag.kind === "archived" || tag.kind === "restore") return keep;

  if (tag.kind === "toggle" || tag.kind === "addItem") {
    const cl = ctx.checklist;
    const o = cl?.overlays.find((x) => x.key === tag.key);
    if (!cl || !o) return keep;
    if (!ev.ok) {
      return {
        ctx: {
          ...ctx,
          checklist: { ...cl, overlays: cl.overlays.filter((x) => x.key !== tag.key) },
          errors: { ...ctx.errors, item: `item error: ${ev.message}` },
        },
        reqs: [],
      };
    }
    const n = ctx.clock + 1;
    const overlays = cl.overlays.map((x) =>
      x.key === tag.key && x.kind === "add" ? { ...x, id: (ev.value as Item).id } : x,
    );
    return { ctx: { ...ctx, clock: n, checklist: { ...cl, overlays } }, reqs: reloadAll(n) };
  }

  // board writes: move, add, rename, archive
  const o = ctx.overlays.find((x) => x.key === tag.key);
  if (!o) return keep;
  const n = ctx.clock + 1;
  if (!ev.ok) {
    const label = tag.kind;
    const msg = `${label} error: ${ev.message}`;
    const errors = { ...ctx.errors };
    // a rename error is only for the card the user is still looking at
    if (label === "move") errors.move = msg;
    else if (label === "add") errors.add = msg;
    else if (label === "rename" && o.kind === "rename" && ctx.selected === o.cardId) errors.rename = msg;
    else if (label === "archive") errors.archive = msg;
    return {
      ctx: { ...ctx, clock: n, overlays: ctx.overlays.filter((x) => x.key !== tag.key), errors },
      reqs: reloadAll(n),
    };
  }
  const overlays = ctx.overlays.map((x): Overlay => {
    if (x.key !== tag.key) return x;
    if (x.kind === "add") return { ...x, id: (ev.value as { id: number }).id, acceptedAt: n };
    return { ...x, acceptedAt: n };
  });
  return { ctx: { ...ctx, clock: n, overlays }, reqs: reloadAll(n) };
}

// ---- the machine ---------------------------------------------------------

export const boardMachine = setup({
  types: { context: {} as Ctx, events: {} as Ev },
  actors: { request },
  actions: {
    start: enqueueActions(({ context, enqueue }) => {
      const plan = startPlan(context);
      enqueue.assign(plan.ctx);
      for (const r of plan.reqs) enqueue.spawnChild("request", { id: r.reqId, input: r });
    }),
    run: enqueueActions(({ context, event, enqueue }) => {
      const plan = step(context, event);
      enqueue.assign(plan.ctx);
      for (const r of plan.reqs) enqueue.spawnChild("request", { id: r.reqId, input: r });
      if (event.type === "settled") enqueue.stopChild(event.reqId);
    }),
  },
}).createMachine({
  id: "board",
  context: initialCtx,
  entry: "start",
  on: {
    retry: { actions: "run" },
    select: { actions: "run" },
    move: { actions: "run" },
    addCard: { actions: "run" },
    rename: { actions: "run" },
    archive: { actions: "run" },
    toggleItem: { actions: "run" },
    addItem: { actions: "run" },
    settled: { actions: "run" },
  },
});
