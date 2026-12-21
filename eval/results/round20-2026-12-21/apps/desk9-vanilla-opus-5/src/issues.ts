import * as api from "./api.js";
import type { Issue, IssueDetail, Comment, Hit } from "./api.js";
import { h, input, setText, errMsg, type Page } from "./dom.js";

type Filter = "open" | "closed";
type Load<T> = { status: "loading" } | { status: "ok"; value: T } | { status: "error"; message: string };

export interface IssuesContext {
  /** the number the issues tab shows, or null while it reads `Issues` */
  getCount(): number | null;
  setCount(n: number | null): void;
  openHelp(seed: { query: string; hits: Hit[]; selected: number }): void;
}

interface Pending<T> { seq: number; value: T }
interface Confirmed<T> { seq: number; value: T }

export function issuesPage(ctx: IssuesContext): Page {
  let alive = true;
  let seqCounter = 0;
  const nextSeq = () => ++seqCounter;

  // ---- current user
  const userInput = input("user", "guest", () => render());
  const currentUser = () => userInput.value.trim();

  // ---- list
  let filter: Filter = "open";
  let list: Load<Issue[]> = { status: "loading" };
  let listSeq = 0; // request seq of the list on screen (or loading)
  /** last open-issues answer, with its request seq, kept across filter switches */
  let openBase: { items: Issue[]; seq: number } | null = null;

  // ---- per-issue overlays (shared by row and detail actions)
  const assignPending = new Map<number, Pending<string>[]>();
  const assignConfirmed = new Map<number, Confirmed<string>>();
  const renamePending = new Map<number, Pending<string>[]>();
  const renameConfirmed = new Map<number, Confirmed<string>>();
  const closePending = new Map<number, Pending<null>[]>();
  const closeConfirmed = new Map<number, number>();

  function addPending<T>(m: Map<number, Pending<T>[]>, id: number, p: Pending<T>) {
    const arr = m.get(id) ?? [];
    arr.push(p);
    m.set(id, arr);
  }
  function dropPending<T>(m: Map<number, Pending<T>[]>, id: number, seq: number) {
    const arr = (m.get(id) ?? []).filter(p => p.seq !== seq);
    if (arr.length) m.set(id, arr); else m.delete(id);
  }
  function confirm<T>(m: Map<number, Confirmed<T>>, id: number, seq: number, value: T) {
    const c = m.get(id);
    if (!c || c.seq < seq) m.set(id, { seq, value });
  }
  function overlay<T>(pend: Map<number, Pending<T>[]>, conf: Map<number, Confirmed<T>>, id: number, base: T, baseSeq: number): T {
    const p = pend.get(id);
    if (p && p.length) return p.reduce((a, b) => (b.seq > a.seq ? b : a)).value;
    const c = conf.get(id);
    if (c && c.seq > baseSeq) return c.value;
    return base;
  }
  const shownAssignee = (i: Issue, baseSeq: number) => overlay(assignPending, assignConfirmed, i.id, i.assignee, baseSeq);
  const shownTitle = (id: number, base: string, baseSeq: number) => overlay(renamePending, renameConfirmed, id, base, baseSeq);
  function closedOut(id: number, baseSeq: number): boolean {
    if ((closePending.get(id) ?? []).length) return true;
    const c = closeConfirmed.get(id);
    return c !== undefined && c > baseSeq;
  }
  function visibleRows(): Issue[] {
    if (list.status !== "ok") return [];
    if (filter === "closed") return list.value;
    return list.value.filter(i => !closedOut(i.id, listSeq));
  }
  const openShowing = () => filter === "open" && list.status === "ok";
  function syncCount() {
    if (openShowing()) ctx.setCount(visibleRows().length);
  }
  /** is the issue among the open issues as last loaded and not already taken out */
  function inOpenBase(id: number): boolean {
    return !!openBase && openBase.items.some(i => i.id === id) && !closedOut(id, openBase.seq);
  }

  function loadList() {
    const seq = nextSeq();
    const f = filter;
    listSeq = seq;
    list = { status: "loading" };
    api.fetchIssues(f).then(
      items => {
        if (!alive || listSeq !== seq) return;
        list = { status: "ok", value: items };
        if (f === "open") openBase = { items, seq };
        syncCount();
        render();
      },
      e => {
        if (!alive || listSeq !== seq) return;
        list = { status: "error", message: errMsg(e) };
        render();
      },
    );
  }

  function setFilter(f: Filter) {
    if (f === filter) return;
    filter = f;
    loadList();
    render();
  }

  // ---- row error
  let rowError: string | null = null;

  // ---- selection / detail
  interface Selection {
    id: number;
    detail: Load<IssueDetail | null>;
    detailSeq: number;
    comments: Load<Comment[]>;
    posts: { seq: number; author: string; text: string; sent: boolean }[];
    labels: Load<string[]>;
    labelBaseSeq: number;
    labelOps: { seq: number; kind: "add" | "remove"; label: string }[];
    related: { query: string; seq: number; state: Load<Hit[]> } | null;
    assignError: string | null;
    renameError: string | null;
    closeError: string | null;
    postError: string | null;
    labelError: string | null;
    lastAssignSeq: number;
    lastRenameSeq: number;
    ui: DetailUi;
  }
  interface DetailUi {
    root: HTMLElement;
    head: HTMLElement;
    errors: HTMLElement;
    assignBtn: HTMLButtonElement;
    titleInput: HTMLInputElement;
    comments: HTMLElement;
    commentInput: HTMLInputElement;
    labels: HTMLElement;
    labelInput: HTMLInputElement;
    related: HTMLElement;
  }
  let sel: Selection | null = null;
  const isSel = (s: Selection) => alive && sel === s;

  function select(id: number) {
    if (sel && sel.id === id) return;
    const s: Selection = {
      id,
      detail: { status: "loading" },
      detailSeq: 0,
      comments: { status: "loading" },
      posts: [],
      labels: { status: "loading" },
      labelBaseSeq: 0,
      labelOps: [],
      related: null,
      assignError: null,
      renameError: null,
      closeError: null,
      postError: null,
      labelError: null,
      lastAssignSeq: 0,
      lastRenameSeq: 0,
      ui: buildDetailUi(),
    };
    sel = s;
    loadDetail(s);
    const cseq = nextSeq();
    api.fetchComments(id).then(
      cs => {
        if (!isSel(s)) return;
        s.comments = { status: "ok", value: cs };
        // posts confirmed before this request started are in the answer
        s.posts = s.posts.filter(p => !p.sent || p.seq > cseq);
        render();
      },
      e => { if (isSel(s)) { s.comments = { status: "error", message: errMsg(e) }; render(); } },
    );
    const lseq = nextSeq();
    api.fetchLabels(id).then(
      ls => {
        if (!isSel(s)) return;
        if (s.labelBaseSeq < lseq) { s.labels = { status: "ok", value: ls }; s.labelBaseSeq = lseq; }
        render();
      },
      e => {
        if (!isSel(s)) return;
        if (s.labels.status !== "ok") s.labels = { status: "error", message: errMsg(e) };
        render();
      },
    );
    render();
  }

  function loadDetail(s: Selection) {
    const seq = nextSeq();
    s.detailSeq = seq;
    s.detail = { status: "loading" };
    s.related = null;
    api.fetchIssue(s.id).then(
      d => {
        if (!isSel(s) || s.detailSeq !== seq) return;
        s.detail = { status: "ok", value: d };
        if (d) loadRelated(s, d.title);
        render();
      },
      e => {
        if (!isSel(s) || s.detailSeq !== seq) return;
        s.detail = { status: "error", message: errMsg(e) };
        render();
      },
    );
  }

  function loadRelated(s: Selection, query: string) {
    const seq = nextSeq();
    const r = { query, seq, state: { status: "loading" } as Load<Hit[]> };
    s.related = r;
    api.search(query).then(
      hits => { if (isSel(s) && s.related === r) { r.state = { status: "ok", value: hits }; render(); } },
      e => { if (isSel(s) && s.related === r) { r.state = { status: "error", message: errMsg(e) }; render(); } },
    );
  }

  // ---- actions (shared)
  function doAssign(id: number, s: Selection | null, fromRow: boolean) {
    const user = currentUser();
    if (!user) return;
    const seq = nextSeq();
    addPending(assignPending, id, { seq, value: user });
    if (fromRow) rowError = null;
    if (s) { s.assignError = null; s.lastAssignSeq = seq; }
    api.assign(id, user).then(
      r => {
        if (!alive) return;
        dropPending(assignPending, id, seq);
        confirm(assignConfirmed, id, seq, r && typeof r.assignee === "string" ? r.assignee : user);
        render();
      },
      e => {
        if (!alive) return;
        dropPending(assignPending, id, seq);
        if (fromRow) rowError = `row error: ${errMsg(e)}`;
        if (s && isSel(s) && s.lastAssignSeq === seq) s.assignError = errMsg(e);
        render();
      },
    );
    render();
  }

  function doClose(id: number, s: Selection | null, fromRow: boolean) {
    if ((closePending.get(id) ?? []).length) return;
    const seq = nextSeq();
    const showing = openShowing();
    const adjusted = !showing && inOpenBase(id);
    addPending(closePending, id, { seq, value: null });
    if (fromRow) rowError = null;
    if (s) s.closeError = null;
    if (showing) syncCount();
    else if (adjusted) { const c = ctx.getCount(); if (c !== null) ctx.setCount(Math.max(0, c - 1)); }
    api.closeIssue(id).then(
      () => {
        if (!alive) return;
        closePending.delete(id);
        const c = closeConfirmed.get(id);
        if (c === undefined || c < seq) closeConfirmed.set(id, seq);
        syncCount();
        render();
      },
      e => {
        if (!alive) return;
        closePending.delete(id);
        if (openShowing()) syncCount();
        else if (adjusted) { const c = ctx.getCount(); if (c !== null) ctx.setCount(c + 1); }
        if (fromRow) rowError = `row error: ${errMsg(e)}`;
        if (s && isSel(s)) s.closeError = `close error: ${errMsg(e)}`;
        render();
      },
    );
    render();
  }

  function doRename(s: Selection) {
    const title = s.ui.titleInput.value.trim();
    if (!title) return;
    const id = s.id;
    const seq = nextSeq();
    addPending(renamePending, id, { seq, value: title });
    s.renameError = null;
    s.lastRenameSeq = seq;
    api.renameIssue(id, title).then(
      r => {
        if (!alive) return;
        dropPending(renamePending, id, seq);
        confirm(renameConfirmed, id, seq, r && typeof r.title === "string" ? r.title : title);
        render();
      },
      e => {
        if (!alive) return;
        dropPending(renamePending, id, seq);
        if (isSel(s) && s.lastRenameSeq === seq) s.renameError = `rename error: ${errMsg(e)}`;
        render();
      },
    );
    render();
  }

  function doPost(s: Selection) {
    const text = s.ui.commentInput.value.trim();
    const author = currentUser();
    if (!text || !author) return;
    s.ui.commentInput.value = "";
    const seq = nextSeq();
    const post = { seq, author, text, sent: false };
    s.posts.push(post);
    s.postError = null;
    api.addComment(s.id, author, text).then(
      c => {
        if (!isSel(s)) return;
        post.sent = true;
        if (c && typeof c.author === "string" && typeof c.text === "string") { post.author = c.author; post.text = c.text; }
        render();
      },
      e => {
        if (!isSel(s)) return;
        s.posts = s.posts.filter(p => p !== post);
        s.postError = `post error: ${errMsg(e)}`;
        render();
      },
    );
    render();
  }

  function shownLabels(s: Selection): string[] {
    let ls = s.labels.status === "ok" ? [...s.labels.value] : [];
    for (const op of s.labelOps) {
      if (op.kind === "add") { if (!ls.includes(op.label)) ls.push(op.label); }
      else ls = ls.filter(l => l !== op.label);
    }
    return ls;
  }

  function labelChange(s: Selection, kind: "add" | "remove", label: string) {
    const seq = nextSeq();
    const op = { seq, kind, label };
    s.labelOps.push(op);
    s.labelError = null;
    const call = kind === "add" ? api.addLabel(s.id, label) : api.removeLabel(s.id, label);
    call.then(
      ls => {
        if (!isSel(s)) return;
        s.labelOps = s.labelOps.filter(o => o !== op);
        if (Array.isArray(ls) && s.labelBaseSeq < seq) { s.labels = { status: "ok", value: ls }; s.labelBaseSeq = seq; }
        render();
      },
      e => {
        if (!isSel(s)) return;
        s.labelOps = s.labelOps.filter(o => o !== op);
        s.labelError = `label error: ${errMsg(e)}`;
        render();
      },
    );
    render();
  }

  function doAddLabel(s: Selection) {
    const label = s.ui.labelInput.value.trim();
    if (!label) return;
    if (shownLabels(s).includes(label)) return;
    s.ui.labelInput.value = "";
    labelChange(s, "add", label);
  }

  // ---- DOM
  const filterOpen = h("button", { testid: "filter-open", text: "open", onClick: () => setFilter("open") });
  const filterClosed = h("button", { testid: "filter-closed", text: "closed", onClick: () => setFilter("closed") });
  const listEl = h("ul", { testid: "list", cls: "list" });
  const rowErrorSlot = h("div");
  const detailEl = h("section", { testid: "detail", cls: "detail" });
  const root = h("div", { cls: "issues" },
    h("label", { cls: "user" }, "user ", userInput),
    h("div", { cls: "filters" }, filterOpen, filterClosed),
    rowErrorSlot,
    h("div", { cls: "cols" }, listEl, detailEl),
  );

  function buildDetailUi(): DetailUi {
    const ui: DetailUi = {
      root: h("div"),
      head: h("div", { cls: "head" }),
      errors: h("div", { cls: "errors" }),
      assignBtn: h("button", { testid: "assign", onClick: () => { if (sel) doAssign(sel.id, sel, false); } }),
      titleInput: input("title-input", "", undefined, () => { if (sel) doRename(sel); }),
      comments: h("div", { testid: "comments" }),
      commentInput: input("comment-input", "", undefined, () => { if (sel) doPost(sel); }),
      labels: h("div", { testid: "labels" }),
      labelInput: input("label-input", "", undefined, () => { if (sel) doAddLabel(sel); }),
      related: h("div", { testid: "related" }),
    };
    ui.titleInput.placeholder = "new title";
    ui.commentInput.placeholder = "comment";
    ui.labelInput.placeholder = "label";
    ui.root.append(
      ui.head,
      h("button", { testid: "retry", text: "retry", onClick: () => { if (sel) { loadDetail(sel); render(); } } }),
      ui.errors,
      h("div", { cls: "actions" },
        ui.assignBtn,
        ui.titleInput,
        h("button", { testid: "rename", text: "rename", onClick: () => { if (sel) doRename(sel); } }),
        h("button", { testid: "close", text: "close", onClick: () => { if (sel) doClose(sel.id, sel, false); } }),
      ),
      h("h3", { text: "comments" }),
      ui.comments,
      h("div", { cls: "actions" }, ui.commentInput, h("button", { testid: "post", text: "post", onClick: () => { if (sel) doPost(sel); } })),
      h("h3", { text: "labels" }),
      ui.labels,
      h("div", { cls: "actions" }, ui.labelInput, h("button", { testid: "add-label", text: "add label", onClick: () => { if (sel) doAddLabel(sel); } })),
    );
    return ui;
  }

  function renderList() {
    const user = currentUser();
    setText(filterOpen, filter === "open" ? "[open]" : "open");
    setText(filterClosed, filter === "closed" ? "[closed]" : "closed");
    listEl.replaceChildren();
    if (list.status === "loading") { listEl.append(h("li", { text: `loading ${filter} issues` })); return; }
    if (list.status === "error") { listEl.append(h("li", { text: `list error: ${list.message}` })); return; }
    for (const i of visibleRows()) {
      const id = i.id;
      const assignee = shownAssignee(i, listSeq);
      const title = shownTitle(id, i.title, listSeq);
      const row = h("span", { testid: "issue", cls: "issue", text: `#${id} ${title} (${assignee ?? "unassigned"})`, onClick: () => select(id) });
      if (sel && sel.id === id) row.classList.add("selected");
      const li = h("li", {}, row,
        h("button", { testid: "row-assign", text: `assign to ${user}`, onClick: e => { e.stopPropagation(); doAssign(id, null, true); } }),
        filter === "open" ? h("button", { testid: "row-close", text: "close", onClick: e => { e.stopPropagation(); doClose(id, null, true); } }) : null,
      );
      listEl.append(li);
    }
  }

  function renderDetail() {
    if (!sel) {
      if (detailEl.firstChild?.nodeType !== Node.TEXT_NODE || detailEl.childNodes.length !== 1) detailEl.replaceChildren("select an issue");
      else setText(detailEl, "select an issue");
      return;
    }
    const s = sel;
    const ui = s.ui;
    if (detailEl.firstChild !== ui.root || detailEl.childNodes.length !== 1) detailEl.replaceChildren(ui.root);

    // heading / body
    ui.head.replaceChildren();
    const d = s.detail;
    if (d.status === "loading") ui.head.append(h("p", { text: `loading #${s.id}` }));
    else if (d.status === "error") ui.head.append(h("p", { text: `detail error: ${d.message}` }));
    else if (d.value === null) ui.head.append(h("p", { text: `detail error: issue #${s.id} not found` }));
    else {
      ui.head.append(
        h("h2", { text: `#${s.id} ${shownTitle(s.id, d.value.title, s.detailSeq)}` }),
        h("p", { cls: "body", text: d.value.body }),
      );
    }

    ui.errors.replaceChildren();
    for (const m of [s.assignError, s.renameError, s.closeError, s.postError, s.labelError]) {
      if (m) ui.errors.append(h("p", { cls: "error", text: m }));
    }
    setText(ui.assignBtn, `assign to ${currentUser()}`);

    // comments
    ui.comments.replaceChildren();
    if (s.comments.status === "loading") ui.comments.append(h("p", { text: "loading comments" }));
    else if (s.comments.status === "error") ui.comments.append(h("p", { text: `comments error: ${s.comments.message}` }));
    else for (const c of s.comments.value) ui.comments.append(h("p", { testid: "comment", text: `${c.author}: ${c.text}` }));
    for (const p of s.posts) ui.comments.append(h("p", { testid: "comment", text: `${p.author}: ${p.text}${p.sent ? "" : " (sending…)"}` }));

    // labels
    ui.labels.replaceChildren();
    if (s.labels.status === "loading" && !s.labelOps.length) ui.labels.append(h("p", { text: "loading labels" }));
    else if (s.labels.status === "error" && !s.labelOps.length) ui.labels.append(h("p", { text: `labels error: ${s.labels.message}` }));
    else {
      if (s.labels.status === "loading") ui.labels.append(h("p", { text: "loading labels" }));
      if (s.labels.status === "error") ui.labels.append(h("p", { text: `labels error: ${s.labels.message}` }));
      for (const l of shownLabels(s)) {
        ui.labels.append(h("span", { cls: "chip" },
          h("span", { testid: "label", text: l }),
          h("button", { testid: "remove-label", text: `remove ${l}`, onClick: () => { if (isSel(s)) labelChange(s, "remove", l); } }),
        ));
      }
    }

    // related help
    const r = s.related;
    if (d.status === "ok" && d.value && r) {
      if (ui.related.parentNode !== ui.root) ui.root.append(ui.related);
      ui.related.replaceChildren(h("h3", { text: "related help" }));
      if (r.state.status === "loading") ui.related.append(h("p", { text: "finding related help" }));
      else if (r.state.status === "error") ui.related.append(h("p", { text: `related help failed: ${r.state.message}` }));
      else if (!r.state.value.length) ui.related.append(h("p", { text: "no related help" }));
      else {
        const hits = r.state.value;
        for (const hit of hits.slice(0, 3)) {
          ui.related.append(h("button", {
            testid: "related-hit", text: hit.name,
            onClick: () => ctx.openHelp({ query: r.query, hits, selected: hit.id }),
          }));
        }
      }
    } else if (ui.related.parentNode) ui.related.remove();
  }

  function render() {
    if (!alive) return;
    renderList();
    rowErrorSlot.replaceChildren();
    if (rowError) rowErrorSlot.append(h("p", { testid: "row-error", cls: "error", text: rowError }));
    renderDetail();
  }

  loadList();
  render();

  return {
    el: root,
    dispose() { alive = false; },
  };
}
