import * as api from "./api.js";
import type { Comment, Hit, Issue, IssueDetail } from "./api.js";
import { el, errorMessage, fill, input, type Page } from "./dom.js";

export interface IssuesContext {
  setOpenCount(n: number): void;
  openHelp(init: { query: string; hits: Hit[]; selectId: number }): void;
}

type Filter = "open" | "closed";

type Op =
  | { kind: "assign"; id: number; user: string }
  | { kind: "rename"; id: number; title: string }
  | { kind: "close"; id: number };

type ListState =
  | { status: "loading"; filter: Filter }
  | { status: "error"; filter: Filter; message: string }
  | { status: "ok"; filter: Filter; items: Issue[] };

type DetailState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "notfound" }
  | { status: "ok"; detail: IssueDetail };

type Remote<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; value: T };

interface Post { author: string; text: string; sending: boolean }
type LabelOp = { kind: "add" | "remove"; label: string };

interface Errors { assign?: string; rename?: string; close?: string; post?: string; label?: string }

interface Selection {
  id: number;
  detail: DetailState;
  detailReq: number;
  comments: Remote<Comment[]>;
  posts: Post[];
  labels: Remote<string[]>;
  labelOps: LabelOp[];
  related: Remote<Hit[]> | null;
  errors: Errors;
  // persistent inputs and regions
  titleInput: HTMLInputElement;
  commentInput: HTMLInputElement;
  labelInput: HTMLInputElement;
  head: HTMLElement;
  assignBtn: HTMLButtonElement;
  errorsBox: HTMLElement;
  commentsBox: HTMLElement;
  labelsBox: HTMLElement;
  relatedBox: HTMLElement;
}

export function mountIssues(ctx: IssuesContext): Page {
  let alive = true;
  let user = "guest";
  let filter: Filter = "open";
  let list: ListState = { status: "loading", filter };
  let listReq = 0;
  let lastOpen: Issue[] | null = null;
  let ops: Op[] = [];
  let rowError = "";
  let sel: Selection | null = null;

  const userInput = input("user", user, v => {
    user = v;
    renderList();
    renderActions();
  }, "Current user");
  const filterOpen = el("button", { testid: "filter-open", text: "Open", onClick: () => setFilter("open") });
  const filterClosed = el("button", { testid: "filter-closed", text: "Closed", onClick: () => setFilter("closed") });
  const rowErrorBox = el("div", { testid: "row-error", className: "error" });
  rowErrorBox.setAttribute("role", "alert");
  const listBox = el("div", { testid: "list", className: "list" });
  const detailBox = el("div", { testid: "detail", className: "detail" });

  const root = el("section", { className: "page issues" },
    el("label", {}, "Current user ", userInput),
    el("div", { className: "filters" }, filterOpen, filterClosed),
    rowErrorBox,
    el("div", { className: "columns" }, listBox, detailBox),
  );

  // ---- derived views ----

  function view(issue: Issue): Issue & { closed: boolean } {
    const out = { ...issue, closed: false };
    for (const op of ops) {
      if (op.id !== issue.id) continue;
      if (op.kind === "assign") out.assignee = op.user;
      else if (op.kind === "rename") out.title = op.title;
      else out.closed = true;
    }
    return out;
  }

  function viewTitle(id: number, title: string): string {
    let t = title;
    for (const op of ops) if (op.id === id && op.kind === "rename") t = op.title;
    return t;
  }

  function patchBase(id: number, patch: (i: Issue) => Issue): void {
    if (list.status === "ok") list = { ...list, items: list.items.map(i => (i.id === id ? patch(i) : i)) };
    if (lastOpen) lastOpen = lastOpen.map(i => (i.id === id ? patch(i) : i));
  }

  function removeOp(op: Op): void {
    ops = ops.filter(o => o !== op);
  }

  function updateCount(): void {
    if (lastOpen) ctx.setOpenCount(lastOpen.map(view).filter(i => !i.closed).length);
  }

  // ---- list ----

  function load(): void {
    const req = ++listReq;
    const f = filter;
    list = { status: "loading", filter: f };
    renderList();
    api.fetchIssues(f).then(
      items => {
        if (!alive || req !== listReq) return;
        list = { status: "ok", filter: f, items };
        if (f === "open") lastOpen = items;
        renderList();
      },
      (e: unknown) => {
        if (!alive || req !== listReq) return;
        list = { status: "error", filter: f, message: errorMessage(e) };
        renderList();
      },
    );
  }

  function setFilter(f: Filter): void {
    if (f === filter) return;
    filter = f;
    load();
  }

  function renderList(): void {
    filterOpen.setAttribute("aria-pressed", String(filter === "open"));
    filterClosed.setAttribute("aria-pressed", String(filter === "closed"));
    rowErrorBox.textContent = rowError ? `row error: ${rowError}` : "";
    updateCount();
    if (list.status === "loading") {
      fill(listBox, `loading ${list.filter} issues`);
      return;
    }
    if (list.status === "error") {
      fill(listBox, `list error: ${list.message}`);
      return;
    }
    const showClose = list.filter === "open";
    const rows = list.items
      .map(view)
      .filter(i => !(showClose && i.closed))
      .map(i => {
        const issueEl = el("span", {
          testid: "issue",
          className: "issue" + (sel && sel.id === i.id ? " selected" : ""),
          text: `#${i.id} ${i.title} (${i.assignee ?? "unassigned"})`,
          onClick: () => select(i.id),
        });
        issueEl.setAttribute("role", "button");
        issueEl.tabIndex = 0;
        issueEl.addEventListener("keydown", ev => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            select(i.id);
          }
        });
        return el("li", { className: "row" },
          issueEl,
          " ",
          el("button", { testid: "row-assign", text: `assign to ${user}`, onClick: () => rowAssign(i.id) }),
          showClose ? el("button", { testid: "row-close", text: "close", onClick: () => rowClose(i.id) }) : null,
        );
      });
    fill(listBox, rows.length ? el("ul", {}, ...rows) : el("p", { text: "no issues" }));
  }

  // ---- shared actions ----

  function doAssign(id: number, onDecline: (msg: string) => void): void {
    const who = user;
    const op: Op = { kind: "assign", id, user: who };
    ops.push(op);
    renderAll();
    api.assign(id, who).then(
      res => {
        if (!alive) return;
        patchBase(id, i => ({ ...i, assignee: res && typeof res.assignee === "string" ? res.assignee : who }));
        removeOp(op);
        renderAll();
      },
      (e: unknown) => {
        if (!alive) return;
        removeOp(op);
        onDecline(errorMessage(e));
        renderAll();
      },
    );
  }

  function doClose(id: number, onDecline: (msg: string) => void): void {
    const op: Op = { kind: "close", id };
    ops.push(op);
    renderAll();
    api.closeIssue(id).then(
      () => {
        if (!alive) return;
        if (list.status === "ok" && list.filter === "open") list = { ...list, items: list.items.filter(i => i.id !== id) };
        if (lastOpen) lastOpen = lastOpen.filter(i => i.id !== id);
        removeOp(op);
        renderAll();
      },
      (e: unknown) => {
        if (!alive) return;
        removeOp(op);
        onDecline(errorMessage(e));
        renderAll();
      },
    );
  }

  function rowAssign(id: number): void {
    if (!user.trim()) return;
    rowError = "";
    doAssign(id, msg => { rowError = msg; });
  }

  function rowClose(id: number): void {
    rowError = "";
    doClose(id, msg => { rowError = msg; });
  }

  // ---- detail ----

  function select(id: number): void {
    if (sel && sel.id === id) return;
    const s: Selection = {
      id,
      detail: { status: "loading" },
      detailReq: 0,
      comments: { status: "loading" },
      posts: [],
      labels: { status: "loading" },
      labelOps: [],
      related: null,
      errors: {},
      titleInput: el("input", { testid: "title-input", type: "text" }),
      commentInput: el("input", { testid: "comment-input", type: "text" }),
      labelInput: el("input", { testid: "label-input", type: "text" }),
      head: el("div", { className: "head" }),
      assignBtn: el("button", { testid: "assign" }),
      errorsBox: el("div", { className: "errors" }),
      commentsBox: el("div", { testid: "comments", className: "comments" }),
      labelsBox: el("div", { testid: "labels", className: "labels" }),
      relatedBox: el("div", { testid: "related", className: "related" }),
    };
    s.titleInput.setAttribute("aria-label", "New title");
    s.commentInput.setAttribute("aria-label", "Comment");
    s.labelInput.setAttribute("aria-label", "Label");
    s.errorsBox.setAttribute("role", "alert");
    s.assignBtn.addEventListener("click", () => detailAssign(s));
    const onEnter = (i: HTMLInputElement, f: () => void) =>
      i.addEventListener("keydown", ev => { if (ev.key === "Enter") f(); });
    onEnter(s.titleInput, () => detailRename(s));
    onEnter(s.commentInput, () => detailPost(s));
    onEnter(s.labelInput, () => detailAddLabel(s));
    sel = s;

    fill(detailBox,
      s.head,
      el("div", { className: "actions" },
        el("button", { testid: "retry", text: "retry", onClick: () => loadDetail(s) }),
        s.assignBtn,
        el("button", { testid: "close", text: "close", onClick: () => detailClose(s) }),
      ),
      el("div", { className: "rename" }, s.titleInput, el("button", { testid: "rename", text: "rename", onClick: () => detailRename(s) })),
      s.errorsBox,
      el("h3", { text: "Labels" }),
      s.labelsBox,
      el("div", { className: "add-label" }, s.labelInput, el("button", { testid: "add-label", text: "add label", onClick: () => detailAddLabel(s) })),
      el("h3", { text: "Comments" }),
      s.commentsBox,
      el("div", { className: "post" }, s.commentInput, el("button", { testid: "post", text: "post", onClick: () => detailPost(s) })),
      s.relatedBox,
    );

    loadDetail(s);
    api.fetchComments(id).then(
      cs => { if (alive && sel === s) { s.comments = { status: "ok", value: cs }; renderComments(s); } },
      (e: unknown) => { if (alive && sel === s) { s.comments = { status: "error", message: errorMessage(e) }; renderComments(s); } },
    );
    api.fetchLabels(id).then(
      ls => { if (alive && sel === s) { s.labels = { status: "ok", value: ls }; renderLabels(s); } },
      (e: unknown) => { if (alive && sel === s) { s.labels = { status: "error", message: errorMessage(e) }; renderLabels(s); } },
    );
    renderList();
    renderDetail(s);
  }

  function loadDetail(s: Selection): void {
    const req = ++s.detailReq;
    s.detail = { status: "loading" };
    renderHead(s);
    api.fetchIssue(s.id).then(
      d => {
        if (!alive || sel !== s || req !== s.detailReq) return;
        s.detail = d ? { status: "ok", detail: d } : { status: "notfound" };
        if (d && !s.related) loadRelated(s, d.title);
        renderDetail(s);
      },
      (e: unknown) => {
        if (!alive || sel !== s || req !== s.detailReq) return;
        s.detail = { status: "error", message: errorMessage(e) };
        renderDetail(s);
      },
    );
  }

  function loadRelated(s: Selection, title: string): void {
    s.related = { status: "loading" };
    api.search(title).then(
      hits => {
        if (!alive || sel !== s) return;
        s.related = { status: "ok", value: hits };
        renderRelated(s, title);
      },
      (e: unknown) => {
        if (!alive || sel !== s) return;
        s.related = { status: "error", message: errorMessage(e) };
        renderRelated(s, title);
      },
    );
    renderRelated(s, title);
  }

  function detailAssign(s: Selection): void {
    if (!user.trim()) return;
    delete s.errors.assign;
    doAssign(s.id, msg => { if (sel === s) s.errors.assign = msg; });
  }

  function detailClose(s: Selection): void {
    delete s.errors.close;
    doClose(s.id, msg => { if (sel === s) s.errors.close = msg; });
  }

  function detailRename(s: Selection): void {
    const title = s.titleInput.value.trim();
    if (!title) return;
    delete s.errors.rename;
    const id = s.id;
    const op: Op = { kind: "rename", id, title };
    ops.push(op);
    renderAll();
    api.renameIssue(id, title).then(
      res => {
        if (!alive) return;
        const t = res && typeof res.title === "string" ? res.title : title;
        patchBase(id, i => ({ ...i, title: t }));
        if (sel && sel.id === id && sel.detail.status === "ok") sel.detail = { status: "ok", detail: { ...sel.detail.detail, title: t } };
        removeOp(op);
        renderAll();
      },
      (e: unknown) => {
        if (!alive) return;
        removeOp(op);
        if (sel === s) s.errors.rename = errorMessage(e);
        renderAll();
      },
    );
  }

  function detailPost(s: Selection): void {
    const text = s.commentInput.value;
    if (!text.trim()) return;
    const author = user;
    delete s.errors.post;
    const post: Post = { author, text, sending: true };
    s.posts.push(post);
    s.commentInput.value = "";
    renderDetail(s);
    api.addComment(s.id, author, text).then(
      c => {
        if (!alive || sel !== s) return;
        post.sending = false;
        if (c && typeof c.author === "string" && typeof c.text === "string") {
          post.author = c.author;
          post.text = c.text;
        }
        renderDetail(s);
      },
      (e: unknown) => {
        if (!alive || sel !== s) return;
        s.posts = s.posts.filter(p => p !== post);
        s.errors.post = errorMessage(e);
        renderDetail(s);
      },
    );
  }

  function shownLabels(s: Selection): string[] {
    let ls = s.labels.status === "ok" ? [...s.labels.value] : [];
    for (const op of s.labelOps) {
      if (op.kind === "add") { if (!ls.includes(op.label)) ls.push(op.label); }
      else ls = ls.filter(l => l !== op.label);
    }
    return ls;
  }

  function labelChange(s: Selection, op: LabelOp): void {
    delete s.errors.label;
    s.labelOps.push(op);
    renderDetail(s);
    const call = op.kind === "add" ? api.addLabel(s.id, op.label) : api.removeLabel(s.id, op.label);
    call.then(
      ls => {
        if (!alive || sel !== s) return;
        s.labelOps = s.labelOps.filter(o => o !== op);
        if (Array.isArray(ls)) s.labels = { status: "ok", value: ls };
        renderDetail(s);
      },
      (e: unknown) => {
        if (!alive || sel !== s) return;
        s.labelOps = s.labelOps.filter(o => o !== op);
        s.errors.label = errorMessage(e);
        renderDetail(s);
      },
    );
  }

  function detailAddLabel(s: Selection): void {
    const label = s.labelInput.value.trim();
    if (!label) return;
    if (shownLabels(s).includes(label)) return;
    s.labelInput.value = "";
    labelChange(s, { kind: "add", label });
  }

  // ---- detail rendering ----

  function renderHead(s: Selection): void {
    const d = s.detail;
    if (d.status === "loading") fill(s.head, el("p", { text: `loading #${s.id}` }));
    else if (d.status === "notfound") fill(s.head, el("p", { className: "error", text: `detail error: issue #${s.id} not found` }));
    else if (d.status === "error") fill(s.head, el("p", { className: "error", text: `detail error: ${d.message}` }));
    else fill(s.head,
      el("h2", { testid: "detail-title", text: `#${d.detail.id} ${viewTitle(d.detail.id, d.detail.title)}` }),
      el("p", { className: "body", text: d.detail.body }),
    );
  }

  function renderErrors(s: Selection): void {
    const e = s.errors;
    fill(s.errorsBox,
      e.assign !== undefined ? el("p", { className: "error", text: `assign error: ${e.assign}` }) : null,
      e.rename !== undefined ? el("p", { className: "error", text: `rename error: ${e.rename}` }) : null,
      e.close !== undefined ? el("p", { className: "error", text: `close error: ${e.close}` }) : null,
      e.post !== undefined ? el("p", { className: "error", text: `post error: ${e.post}` }) : null,
      e.label !== undefined ? el("p", { className: "error", text: `label error: ${e.label}` }) : null,
    );
  }

  function renderComments(s: Selection): void {
    const c = s.comments;
    const head = c.status === "loading" ? el("p", { text: "loading comments" })
      : c.status === "error" ? el("p", { className: "error", text: `comments error: ${c.message}` })
      : null;
    const all = [
      ...(c.status === "ok" ? c.value.map(x => ({ author: x.author, text: x.text, sending: false })) : []),
      ...s.posts,
    ];
    fill(s.commentsBox, head,
      all.length ? el("ul", {}, ...all.map(p =>
        el("li", { testid: "comment", text: `${p.author}: ${p.text}${p.sending ? " (sending…)" : ""}` }))) : null,
    );
  }

  function renderLabels(s: Selection): void {
    const l = s.labels;
    if (l.status === "loading") { fill(s.labelsBox, "loading labels"); return; }
    if (l.status === "error") { fill(s.labelsBox, el("span", { className: "error", text: `labels error: ${l.message}` })); return; }
    fill(s.labelsBox, ...shownLabels(s).map(label =>
      el("span", { className: "label-chip" },
        el("span", { testid: "label", text: label }),
        " ",
        el("button", { testid: "remove-label", text: `remove ${label}`, onClick: () => labelChange(s, { kind: "remove", label }) }),
      )));
  }

  function renderRelated(s: Selection, title?: string): void {
    const r = s.related;
    if (!r) { s.relatedBox.hidden = true; fill(s.relatedBox); return; }
    s.relatedBox.hidden = false;
    const q = title ?? (s.detail.status === "ok" ? s.detail.detail.title : "");
    if (title !== undefined) s.relatedBox.dataset.query = title;
    const query = s.relatedBox.dataset.query ?? q;
    if (r.status === "loading") fill(s.relatedBox, "finding related help");
    else if (r.status === "error") fill(s.relatedBox, el("span", { className: "error", text: `related help failed: ${r.message}` }));
    else if (!r.value.length) fill(s.relatedBox, "no related help");
    else {
      const hits = r.value;
      fill(s.relatedBox, el("span", { text: "Related help: " }), ...hits.slice(0, 3).map(h =>
        el("button", { testid: "related-hit", text: h.name, onClick: () => ctx.openHelp({ query, hits, selectId: h.id }) })));
    }
  }

  function renderActions(): void {
    if (sel) sel.assignBtn.textContent = `assign to ${user}`;
  }

  function renderDetail(s: Selection): void {
    if (sel !== s) return;
    renderHead(s);
    renderActions();
    renderErrors(s);
    renderComments(s);
    renderLabels(s);
    renderRelated(s);
  }

  function renderAll(): void {
    renderList();
    if (sel) renderDetail(sel);
  }

  fill(detailBox, el("p", { text: "select an issue" }));
  load();

  return {
    root,
    dispose() { alive = false; },
  };
}
