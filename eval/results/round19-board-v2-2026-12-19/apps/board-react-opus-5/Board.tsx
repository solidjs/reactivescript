import { useEffect, useState } from "react";
import * as api from "./api.js";
import type { Card, Column, Item } from "./api.js";
import { errorMessage, nextSeq } from "./util";

const COLUMNS: Column[] = ["todo", "doing", "done"];
const NAMES: Record<Column, string> = { todo: "To do", doing: "Doing", done: "Done" };
const WIP_LIMIT = 3;

// ---------------------------------------------------------------------------------------------------------------------
// Board data: what the server last told us (base), plus our writes it has not answered yet (ops), applied in order.
// An accepted write is folded into the base; a declined one is dropped, so only that write is undone.

type ColState = { status: "loading" | "error" | "ok"; error: string; token: number; cards: Card[] };
type Base = Record<Column, ColState>;

type BoardOp =
  | { kind: "move"; opId: number; id: number; col: Column; index: number }
  | { kind: "add"; opId: number; title: string }
  | { kind: "rename"; opId: number; id: number; title: string }
  | { kind: "archive"; opId: number; id: number }
  | { kind: "count"; opId: number; id: number; dDone: number; dTotal: number };

type Lists = Record<Column, Card[]>;

function locate(lists: Lists, id: number): { col: Column; index: number } | null {
  for (const col of COLUMNS) {
    const index = lists[col].findIndex(c => c.id === id);
    if (index >= 0) return { col, index };
  }
  return null;
}

/** applies one op to lists that the caller owns (mutates them) */
function applyOp(lists: Lists, op: BoardOp): void {
  switch (op.kind) {
    case "move": {
      const at = locate(lists, op.id);
      if (!at) return;
      const [card] = lists[at.col].splice(at.index, 1);
      const target = lists[op.col];
      target.splice(Math.max(0, Math.min(op.index, target.length)), 0, card);
      return;
    }
    case "rename":
    case "count": {
      const at = locate(lists, op.id);
      if (!at) return;
      const card = lists[at.col][at.index];
      lists[at.col][at.index] =
        op.kind === "rename"
          ? { ...card, title: op.title }
          : { ...card, done: Math.max(0, card.done + op.dDone), total: Math.max(0, card.total + op.dTotal) };
      return;
    }
    case "archive": {
      const at = locate(lists, op.id);
      if (at) lists[at.col].splice(at.index, 1);
      return;
    }
    case "add":
      return;
  }
}

function listsOf(base: Base): Lists {
  return { todo: [...base.todo.cards], doing: [...base.doing.cards], done: [...base.done.cards] };
}

function fold(base: Base, op: BoardOp): Base {
  const lists = listsOf(base);
  applyOp(lists, op);
  return {
    todo: { ...base.todo, cards: lists.todo },
    doing: { ...base.doing, cards: lists.doing },
    done: { ...base.done, cards: lists.done },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Checklist data: the loaded card's items, plus item writes. A write the server accepted stays applied ("confirmed")
// until a checklist load that was asked after the acceptance lands, so an older load cannot hide it.

type Checklist = { cardId: number; token: number; status: "loading" | "error" | "ok"; error: string; items: Item[] };

type ItemOp =
  | { kind: "toggle"; opId: number; cardId: number; itemId: number; done: boolean; confirmedAt: number | null }
  | { kind: "add"; opId: number; cardId: number; text: string; item: Item | null; confirmedAt: number | null };

type ShownItem = { key: string; id: number | null; text: string; done: boolean };

function deriveItems(items: Item[], ops: ItemOp[], cardId: number): ShownItem[] {
  const rows: ShownItem[] = items.map(i => ({ key: `i${i.id}`, id: i.id, text: i.text, done: i.done }));
  const pendingAdds: ShownItem[] = [];
  for (const op of ops) {
    if (op.cardId !== cardId) continue;
    if (op.kind === "toggle") {
      const row = rows.find(r => r.id === op.itemId);
      if (row) row.done = op.done;
    } else if (op.item) {
      const item = op.item;
      if (!rows.some(r => r.id === item.id)) rows.push({ key: `i${item.id}`, id: item.id, text: item.text, done: item.done });
    } else {
      pendingAdds.push({ key: `a${op.opId}`, id: null, text: op.text, done: false });
    }
  }
  return [...rows, ...pendingAdds];
}

type Errors = { move: string | null; add: string | null; archive: string | null };
type CardError = { cardId: number; message: string } | null;

function initialBase(): Base {
  return {
    todo: { status: "loading", error: "", token: 0, cards: [] },
    doing: { status: "loading", error: "", token: 0, cards: [] },
    done: { status: "loading", error: "", token: 0, cards: [] },
  };
}

type Landed = { cards: Card[] } | { error: string };

/** the base after a column load lands, if it is still the load the column waits for */
function landed(col: Column, token: number, result: Landed) {
  return (b: Base): Base => {
    if (b[col].token !== token) return b;
    const next: ColState =
      "cards" in result
        ? { status: "ok", error: "", token, cards: result.cards }
        : { status: "error", error: result.error, token, cards: [] };
    return { ...b, [col]: next };
  };
}

export default function Board() {
  const [base, setBase] = useState<Base>(initialBase);
  const [ops, setOps] = useState<BoardOp[]>([]);
  const [errors, setErrors] = useState<Errors>({ move: null, add: null, archive: null });
  const [newCard, setNewCard] = useState("");

  const [selected, setSelected] = useState<number | null>(null);
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  const [itemOps, setItemOps] = useState<ItemOp[]>([]);
  const [titleInput, setTitleInput] = useState("");
  const [itemInput, setItemInput] = useState("");
  const [renameError, setRenameError] = useState<CardError>(null);
  const [itemError, setItemError] = useState<CardError>(null);

  // ---- loading the columns ----
  const landColumn = (col: Column, token: number, result: Landed) => setBase(landed(col, token, result));

  const loadColumn = (col: Column, token: number) => {
    api.fetchCards(col).then(
      cards => landColumn(col, token, { cards }),
      (e: unknown) => landColumn(col, token, { error: errorMessage(e) }),
    );
  };

  useEffect(() => {
    let live = true;
    for (const col of COLUMNS) {
      api.fetchCards(col).then(
        cards => { if (live) setBase(landed(col, 0, { cards })); },
        (e: unknown) => { if (live) setBase(landed(col, 0, { error: errorMessage(e) })); },
      );
    }
    return () => { live = false; };
  }, []);

  const retry = (col: Column) => {
    const token = nextSeq();
    setBase(b => ({ ...b, [col]: { status: "loading", error: "", token, cards: [] } }));
    loadColumn(col, token);
  };

  // ---- what the board shows ----
  const lists = listsOf(base);
  for (const op of ops) applyOp(lists, op);
  const adding = ops.filter((op): op is Extract<BoardOp, { kind: "add" }> => op.kind === "add");
  const shownCount = (col: Column) => lists[col].length + (col === "todo" ? adding.length : 0);
  const doingFull = shownCount("doing") >= WIP_LIMIT;

  const settleOp = (opId: number) => setOps(o => o.filter(x => x.opId !== opId));

  // ---- moving ----
  const move = (id: number, dir: "left" | "right" | "up" | "down") => {
    const at = locate(lists, id);
    if (!at) return;
    let col = at.col;
    let index: number;
    if (dir === "left" || dir === "right") {
      const ci = COLUMNS.indexOf(at.col) + (dir === "left" ? -1 : 1);
      if (ci < 0 || ci >= COLUMNS.length) return;
      col = COLUMNS[ci];
      if (base[col].status !== "ok") return;
      if (col === "doing" && doingFull) return;
      index = lists[col].length;
    } else {
      index = at.index + (dir === "up" ? -1 : 1);
      if (index < 0 || index >= lists[col].length) return;
    }
    const op: BoardOp = { kind: "move", opId: nextSeq(), id, col, index };
    setErrors(e => ({ ...e, move: null }));
    setOps(o => [...o, op]);
    api.moveCard(id, col, index).then(
      res => {
        const column = COLUMNS.includes(res.column as Column) ? (res.column as Column) : col;
        setBase(b => fold(b, { ...op, col: column, index: res.index }));
        settleOp(op.opId);
      },
      (e: unknown) => {
        settleOp(op.opId);
        setErrors(er => ({ ...er, move: `move error: ${errorMessage(e)}` }));
      },
    );
  };

  // ---- adding a card ----
  const addCard = () => {
    const title = newCard.trim();
    if (!title) return;
    const opId = nextSeq();
    setErrors(e => ({ ...e, add: null }));
    setNewCard("");
    setOps(o => [...o, { kind: "add", opId, title }]);
    api.addCard("todo", title).then(
      res => {
        setBase(b => ({ ...b, todo: { ...b.todo, cards: [...b.todo.cards, { id: res.id, title: res.title, done: 0, total: 0 }] } }));
        settleOp(opId);
      },
      (e: unknown) => {
        settleOp(opId);
        setErrors(er => ({ ...er, add: `add error: ${errorMessage(e)}` }));
      },
    );
  };

  // ---- selecting ----
  const loadChecklist = (cardId: number) => {
    const token = nextSeq();
    setChecklist({ cardId, token, status: "loading", error: "", items: [] });
    api.fetchChecklist(cardId).then(
      items => {
        setChecklist(c => (c && c.token === token ? { ...c, status: "ok", items } : c));
        // writes accepted before this load was asked are in its answer now
        setItemOps(o => o.filter(op => op.cardId !== cardId || op.confirmedAt === null || op.confirmedAt > token));
      },
      (e: unknown) => setChecklist(c => (c && c.token === token ? { ...c, status: "error", error: errorMessage(e) } : c)),
    );
  };

  const select = (id: number) => {
    if (id === selected) return;
    setSelected(id);
    setTitleInput("");
    setItemInput("");
    setRenameError(null);
    setItemError(null);
    loadChecklist(id);
  };

  const clearSelection = () => {
    setSelected(null);
    setChecklist(null);
    setTitleInput("");
    setItemInput("");
    setRenameError(null);
    setItemError(null);
  };

  const selectedAt = selected === null ? null : locate(lists, selected);
  const selectedCard = selectedAt ? lists[selectedAt.col][selectedAt.index] : null;

  // ---- rename ----
  const rename = () => {
    if (selected === null) return;
    const title = titleInput.trim();
    if (!title) return;
    const id = selected;
    const op: BoardOp = { kind: "rename", opId: nextSeq(), id, title };
    setRenameError(null);
    setOps(o => [...o, op]);
    api.renameCard(id, title).then(
      res => {
        setBase(b => fold(b, { ...op, title: res.title }));
        settleOp(op.opId);
      },
      (e: unknown) => {
        settleOp(op.opId);
        setRenameError({ cardId: id, message: `rename error: ${errorMessage(e)}` });
      },
    );
  };

  // ---- archive ----
  const archive = () => {
    if (selected === null) return;
    const id = selected;
    const op: BoardOp = { kind: "archive", opId: nextSeq(), id };
    setErrors(e => ({ ...e, archive: null }));
    clearSelection();
    setOps(o => [...o, op]);
    api.archiveCard(id).then(
      () => {
        setBase(b => fold(b, op));
        settleOp(op.opId);
      },
      (e: unknown) => {
        settleOp(op.opId);
        setErrors(er => ({ ...er, archive: `archive error: ${errorMessage(e)}` }));
      },
    );
  };

  // ---- checklist ----
  const shownItems =
    checklist && checklist.status === "ok" ? deriveItems(checklist.items, itemOps, checklist.cardId) : [];

  const settleItemOp = (opId: number, accepted: Partial<ItemOp> | null) =>
    setItemOps(o =>
      accepted ? o.map(x => (x.opId === opId ? ({ ...x, ...accepted, confirmedAt: nextSeq() } as ItemOp) : x)) : o.filter(x => x.opId !== opId),
    );

  const toggle = (row: ShownItem) => {
    if (!checklist || row.id === null) return;
    const cardId = checklist.cardId;
    const itemId = row.id;
    const done = !row.done;
    const opId = nextSeq();
    const countOp: BoardOp = { kind: "count", opId, id: cardId, dDone: done ? 1 : -1, dTotal: 0 };
    setItemError(null);
    setItemOps(o => [...o, { kind: "toggle", opId, cardId, itemId, done, confirmedAt: null }]);
    setOps(o => [...o, countOp]);
    api.toggleItem(cardId, itemId, done).then(
      () => {
        settleItemOp(opId, {});
        setBase(b => fold(b, countOp));
        settleOp(opId);
      },
      (e: unknown) => {
        settleItemOp(opId, null);
        settleOp(opId);
        setItemError({ cardId, message: `item error: ${errorMessage(e)}` });
      },
    );
  };

  const addItem = () => {
    if (!checklist || checklist.status !== "ok") return;
    const text = itemInput.trim();
    if (!text) return;
    const cardId = checklist.cardId;
    const opId = nextSeq();
    const countOp: BoardOp = { kind: "count", opId, id: cardId, dDone: 0, dTotal: 1 };
    setItemError(null);
    setItemInput("");
    setItemOps(o => [...o, { kind: "add", opId, cardId, text, item: null, confirmedAt: null }]);
    setOps(o => [...o, countOp]);
    api.addItem(cardId, text).then(
      item => {
        settleItemOp(opId, { item });
        setBase(b => fold(b, item.done ? { ...countOp, dDone: 1 } : countOp));
        settleOp(opId);
      },
      (e: unknown) => {
        settleItemOp(opId, null);
        settleOp(opId);
        setItemError({ cardId, message: `item error: ${errorMessage(e)}` });
      },
    );
  };

  // ---- render ----
  const heading = (col: Column) => (base[col].status === "ok" ? `${NAMES[col]} (${shownCount(col)})` : NAMES[col]);

  const doneCount = shownItems.filter(i => i.done).length;

  return (
    <section className="board-page">
      {errors.move && <p className="error" data-testid="move-error" role="alert">{errors.move}</p>}
      {errors.archive && <p className="error" data-testid="archive-error" role="alert">{errors.archive}</p>}
      <div className="columns" style={{ display: "flex", gap: "1rem", alignItems: "flex-start" }}>
        {COLUMNS.map((col, ci) => {
          const state = base[col];
          const cards = lists[col];
          return (
            <div key={col} className="column" data-testid={`col-${col}`} style={{ flex: 1 }}>
              <h2 data-testid={`head-${col}`}>{heading(col)}</h2>
              {state.status === "loading" && <p>loading</p>}
              {state.status === "error" && (
                <p>
                  <span role="alert">error: {state.error}</span>{" "}
                  <button type="button" data-testid={`retry-${col}`} onClick={() => retry(col)}>retry</button>
                </p>
              )}
              {state.status === "ok" && (
                <ul>
                  {cards.map((c, i) => {
                    const leftCol = ci > 0 ? COLUMNS[ci - 1] : null;
                    const rightCol = ci < COLUMNS.length - 1 ? COLUMNS[ci + 1] : null;
                    const blocked = (target: Column) =>
                      base[target].status !== "ok" || (target === "doing" && doingFull);
                    return (
                      <li key={c.id} className={c.id === selected ? "selected" : undefined}>
                        <span data-testid="card" role="button" tabIndex={0} onClick={() => select(c.id)}
                          onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(c.id); } }}>
                          #{c.id} {c.title} · {c.done}/{c.total}
                        </span>{" "}
                        {leftCol && (
                          <button type="button" data-testid="left" aria-label="move left" disabled={blocked(leftCol)}
                            onClick={() => move(c.id, "left")}>←</button>
                        )}
                        {rightCol && (
                          <button type="button" data-testid="right" aria-label="move right" disabled={blocked(rightCol)}
                            onClick={() => move(c.id, "right")}>→</button>
                        )}
                        {i > 0 && (
                          <button type="button" data-testid="up" aria-label="move up" onClick={() => move(c.id, "up")}>↑</button>
                        )}
                        {i < cards.length - 1 && (
                          <button type="button" data-testid="down" aria-label="move down" onClick={() => move(c.id, "down")}>↓</button>
                        )}
                      </li>
                    );
                  })}
                  {col === "todo" &&
                    adding.map(a => (
                      <li key={`add-${a.opId}`} className="adding">
                        <span data-testid="card">{a.title} (adding…)</span>
                      </li>
                    ))}
                </ul>
              )}
              {col === "todo" && (
                <form onSubmit={e => { e.preventDefault(); addCard(); }}>
                  <input data-testid="new-card" aria-label="new card title" value={newCard}
                    onChange={e => setNewCard(e.target.value)} />
                  <button type="submit" data-testid="add-card">add</button>
                  {errors.add && <p className="error" data-testid="add-error" role="alert">{errors.add}</p>}
                </form>
              )}
            </div>
          );
        })}
      </div>

      <aside data-testid="detail" className="detail">
        {selected === null || !selectedCard || !selectedAt ? (
          <p>select a card</p>
        ) : (
          <>
            <h2>#{selectedCard.id} {selectedCard.title}</h2>
            <p>in {NAMES[selectedAt.col]}</p>
            <form onSubmit={e => { e.preventDefault(); rename(); }}>
              <input data-testid="title-input" aria-label="new title" value={titleInput}
                onChange={e => setTitleInput(e.target.value)} />
              <button type="submit" data-testid="rename">rename</button>
            </form>
            {renameError && renameError.cardId === selected && <p className="error" role="alert">{renameError.message}</p>}
            <button type="button" data-testid="archive" onClick={archive}>archive</button>
            {itemError && itemError.cardId === selected && <p className="error" role="alert">{itemError.message}</p>}
            <div data-testid="checklist">
              {(!checklist || checklist.status === "loading") && <p>loading checklist</p>}
              {checklist && checklist.status === "error" && <p role="alert">checklist error: {checklist.error}</p>}
              {checklist && checklist.status === "ok" && (
                <>
                  <ul>
                    {shownItems.map(row => (
                      <li key={row.key}>
                        <span data-testid="item">
                          {row.done ? "[x]" : "[ ]"} {row.text}{row.id === null ? " (adding…)" : ""}
                        </span>{" "}
                        {row.id !== null && (
                          <button type="button" data-testid="toggle" onClick={() => toggle(row)}>toggle</button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <p data-testid="progress">{doneCount}/{shownItems.length} done</p>
                </>
              )}
            </div>
            <form onSubmit={e => { e.preventDefault(); addItem(); }}>
              <input data-testid="item-input" aria-label="new item" value={itemInput}
                onChange={e => setItemInput(e.target.value)} />
              <button type="submit" data-testid="add-item">add item</button>
            </form>
          </>
        )}
      </aside>
    </section>
  );
}
