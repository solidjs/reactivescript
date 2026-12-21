import * as api from "./api.js";
import type { Comment, Hit, Issue, IssueDetail } from "./api.js";
import { activatable, fill, h, message, onEnter, setMessage, setText } from "./dom.js";

export interface HelpInit {
  query: string;
  hits: Hit[];
  selectedId: number;
}

export interface IssuesContext {
  /** the number of open issues the page shows */
  setCount(n: number): void;
  /** open the help page on a related hit */
  openHelp(init: HelpInit): void;
}

type Filter = "open" | "closed";

type Op =
  | { seq: number; kind: "assign"; id: number; assignee: string }
  | { seq: number; kind: "rename"; id: number; title: string }
  | { seq: number; kind: "close"; id: number };

type ListState =
  | { s: "loading"; filter: Filter }
  | { s: "error"; filter: Filter; msg: string }
  | { s: "ok"; filter: Filter; base: Issue[] };

type DetailState =
  | { s: "loading" }
  | { s: "ok"; data: IssueDetail }
  | { s: "missing" }
  | { s: "error"; msg: string };

type CommentsState = { s: "loading" } | { s: "error"; msg: string } | { s: "ok"; base: Comment[] };
type LocalPost = { key: number; author: string; text: string; pending: boolean };

type LabelsState = { s: "loading" } | { s: "error"; msg: string } | { s: "ok"; base: string[] };
type LabelOp = { seq: number; kind: "add" | "remove"; label: string };

type RelatedState =
  | { s: "idle" }
  | { s: "loading"; q: string }
  | { s: "error"; q: string; msg: string }
  | { s: "ok"; q: string; hits: Hit[] };

interface DetailDom {
  status: HTMLElement;
  assign: HTMLButtonElement;
  assignError: HTMLElement;
  titleInput: HTMLInputElement;
  renameError: HTMLElement;
  closeError: HTMLElement;
  labels: HTMLElement;
  labelInput: HTMLInputElement;
  labelError: HTMLElement;
  comments: HTMLElement;
  commentInput: HTMLInputElement;
  postError: HTMLElement;
  relatedSlot: HTMLElement;
  related: HTMLElement;
}

interface Selection {
  id: number;
  detail: DetailState;
  detailReq: number;
  comments: CommentsState;
  posts: LocalPost[];
  labels: LabelsState;
  labelOps: LabelOp[];
  /** seq of the request whose label list is the base */
  labelsApplied: number;
  related: RelatedState;
  relatedReq: number;
  assignError: string | null;
  renameError: string | null;
  closeError: string | null;
  postError: string | null;
  labelError: string | null;
  dom: DetailDom;
}

export function mountIssues(container: HTMLElement, ctx: IssuesContext): () => void {
  let alive = true;
  let seq = 0;
  const next = () => ++seq;

  let user = "guest";
  let filter: Filter = "open";
  let list: ListState = { s: "loading", filter };
  let listReq = 0;
  /** the last open issues the server answered, kept in step with accepted changes */
  let openBase: Issue[] | null = null;
  /** changes asked of the server and not answered yet, oldest first */
  let ops: Op[] = [];
  /** per issue and field, the seq of the change last applied to the bases */
  const applied = new Map<string, number>();
  let rowError: string | null = null;
  let sel: Selection | null = null;

  // ---- static DOM ----
  const userInput = h("input", { testid: "user" });
  userInput.value = user;
  userInput.setAttribute("aria-label", "Current user");
  userInput.addEventListener("input", () => {
    user = userInput.value;
    render();
  });

  const filterOpen = h("button", { testid: "filter-open", text: "open", onClick: () => setFilter("open") });
  const filterClosed = h("button", { testid: "filter-closed", text: "closed", onClick: () => setFilter("closed") });
  const listEl = h("div", { testid: "list", cls: "list" });
  listEl.setAttribute("aria-live", "polite");
  const rowErrorSlot = h("div");
  const detailEl = h("section", { testid: "detail", cls: "detail" });

  fill(
    container,
    h("div", { cls: "issues" },
      h("div", { cls: "bar" },
        h("label", {}, "User ", userInput),
        h("span", { cls: "filters" }, filterOpen, filterClosed),
      ),
      h("div", { cls: "columns" },
        h("div", { cls: "col" }, rowErrorSlot, listEl),
        detailEl,
      ),
    ),
  );

  // ---- helpers ----
  const pendingClose = (id: number) => ops.some(o => o.kind === "close" && o.id === id);

  function shown(issue: Issue): Issue {
    let out = issue;
    for (const o of ops) {
      if (o.id !== issue.id) continue;
      if (o.kind === "assign") out = { ...out, assignee: o.assignee };
      else if (o.kind === "rename") out = { ...out, title: o.title };
    }
    return out;
  }

  function fresh(id: number, field: string, opSeq: number): boolean {
    const key = `${id}:${field}`;
    if ((applied.get(key) ?? 0) > opSeq) return false;
    applied.set(key, opSeq);
    return true;
  }

  function patchBases(id: number, fn: (i: Issue) => Issue) {
    const patch = (arr: Issue[]) => arr.map(i => (i.id === id ? fn(i) : i));
    if (list.s === "ok") list = { ...list, base: patch(list.base) };
    if (openBase) openBase = patch(openBase);
  }

  function removeOp(op: Op) {
    ops = ops.filter(o => o !== op);
  }

  // ---- list ----
  function setFilter(f: Filter) {
    if (f === filter && list.s !== "error") return;
    filter = f;
    loadList();
  }

  function loadList() {
    const req = ++listReq;
    const f = filter;
    list = { s: "loading", filter: f };
    render();
    api.fetchIssues(f).then(
      issues => {
        if (!alive || req !== listReq) return;
        list = { s: "ok", filter: f, base: issues };
        if (f === "open") openBase = issues;
        render();
      },
      err => {
        if (!alive || req !== listReq) return;
        list = { s: "error", filter: f, msg: message(err) };
        render();
      },
    );
  }

  // ---- actions shared by rows and the detail ----
  function doAssign(id: number, fromRow: boolean) {
    const who = user;
    const op: Op = { seq: next(), kind: "assign", id, assignee: who };
    ops.push(op);
    const s = sel;
    if (fromRow) rowError = null;
    else if (s) s.assignError = null;
    render();
    api.assign(id, who).then(
      res => {
        if (!alive) return;
        removeOp(op);
        if (fresh(id, "assignee", op.seq)) patchBases(id, i => ({ ...i, assignee: res.assignee }));
        render();
      },
      err => {
        if (!alive) return;
        removeOp(op);
        if (fromRow) rowError = `row error: ${message(err)}`;
        else if (s && sel === s) s.assignError = message(err);
        render();
      },
    );
  }

  function doClose(id: number, fromRow: boolean) {
    const op: Op = { seq: next(), kind: "close", id };
    ops.push(op);
    const s = sel;
    if (fromRow) rowError = null;
    else if (s) s.closeError = null;
    render();
    api.closeIssue(id).then(
      () => {
        if (!alive) return;
        removeOp(op);
        if (list.s === "ok" && list.filter === "open") list = { ...list, base: list.base.filter(i => i.id !== id) };
        if (openBase) openBase = openBase.filter(i => i.id !== id);
        render();
      },
      err => {
        if (!alive) return;
        removeOp(op);
        if (fromRow) rowError = `row error: ${message(err)}`;
        else if (s && sel === s) s.closeError = `close error: ${message(err)}`;
        render();
      },
    );
  }

  function doRename(s: Selection) {
    const title = s.dom.titleInput.value.trim();
    if (!title) return;
    s.dom.titleInput.value = "";
    const id = s.id;
    const op: Op = { seq: next(), kind: "rename", id, title };
    ops.push(op);
    s.renameError = null;
    render();
    api.renameIssue(id, title).then(
      res => {
        if (!alive) return;
        removeOp(op);
        if (fresh(id, "title", op.seq)) {
          patchBases(id, i => ({ ...i, title: res.title }));
          if (sel && sel.id === id && sel.detail.s === "ok") {
            sel.detail = { s: "ok", data: { ...sel.detail.data, title: res.title } };
          }
        }
        render();
      },
      err => {
        if (!alive) return;
        removeOp(op);
        if (sel === s) s.renameError = `rename error: ${message(err)}`;
        render();
      },
    );
  }

  // ---- selection ----
  function select(id: number) {
    if (sel && sel.id === id) return;
    const dom = buildDetail();
    const s: Selection = {
      id,
      detail: { s: "loading" },
      detailReq: 0,
      comments: { s: "loading" },
      posts: [],
      labels: { s: "loading" },
      labelOps: [],
      labelsApplied: 0,
      related: { s: "idle" },
      relatedReq: 0,
      assignError: null,
      renameError: null,
      closeError: null,
      postError: null,
      labelError: null,
      dom,
    };
    sel = s;
    loadDetail(s);
    loadComments(s);
    loadLabels(s);
    render();
  }

  function loadDetail(s: Selection) {
    const req = ++s.detailReq;
    s.detail = { s: "loading" };
    render();
    api.fetchIssue(s.id).then(
      d => {
        if (!alive || sel !== s || req !== s.detailReq) return;
        s.detail = d ? { s: "ok", data: d } : { s: "missing" };
        if (d) loadRelated(s, d.title);
        render();
      },
      err => {
        if (!alive || sel !== s || req !== s.detailReq) return;
        s.detail = { s: "error", msg: message(err) };
        render();
      },
    );
  }

  function loadRelated(s: Selection, q: string) {
    if ((s.related.s === "ok" || s.related.s === "loading") && s.related.q === q) return;
    const req = ++s.relatedReq;
    s.related = { s: "loading", q };
    api.search(q).then(
      hits => {
        if (!alive || sel !== s || req !== s.relatedReq) return;
        s.related = { s: "ok", q, hits };
        render();
      },
      err => {
        if (!alive || sel !== s || req !== s.relatedReq) return;
        s.related = { s: "error", q, msg: message(err) };
        render();
      },
    );
  }

  function loadComments(s: Selection) {
    api.fetchComments(s.id).then(
      cs => {
        if (!alive || sel !== s) return;
        s.comments = { s: "ok", base: cs };
        render();
      },
      err => {
        if (!alive || sel !== s) return;
        s.comments = { s: "error", msg: message(err) };
        render();
      },
    );
  }

  function loadLabels(s: Selection) {
    const req = next();
    api.fetchLabels(s.id).then(
      ls => {
        if (!alive || sel !== s) return;
        if (req > s.labelsApplied) {
          s.labelsApplied = req;
          s.labels = { s: "ok", base: ls };
        }
        render();
      },
      err => {
        if (!alive || sel !== s) return;
        if (s.labels.s !== "ok") s.labels = { s: "error", msg: message(err) };
        render();
      },
    );
  }

  function shownLabels(s: Selection): string[] {
    let out = s.labels.s === "ok" ? s.labels.base.slice() : [];
    for (const o of s.labelOps) {
      if (o.kind === "add") {
        if (!out.includes(o.label)) out.push(o.label);
      } else out = out.filter(l => l !== o.label);
    }
    return out;
  }

  function changeLabel(s: Selection, kind: "add" | "remove", label: string) {
    const op: LabelOp = { seq: next(), kind, label };
    s.labelOps.push(op);
    s.labelError = null;
    render();
    const call = kind === "add" ? api.addLabel(s.id, label) : api.removeLabel(s.id, label);
    call.then(
      ls => {
        if (!alive || sel !== s) return;
        s.labelOps = s.labelOps.filter(o => o !== op);
        if (op.seq > s.labelsApplied) {
          s.labelsApplied = op.seq;
          s.labels = { s: "ok", base: ls };
        }
        render();
      },
      err => {
        if (!alive || sel !== s) return;
        s.labelOps = s.labelOps.filter(o => o !== op);
        s.labelError = `label error: ${message(err)}`;
        render();
      },
    );
  }

  function addLabel(s: Selection) {
    const label = s.dom.labelInput.value.trim();
    if (!label) return;
    if (shownLabels(s).includes(label)) return;
    s.dom.labelInput.value = "";
    changeLabel(s, "add", label);
  }

  function post(s: Selection) {
    const text = s.dom.commentInput.value.trim();
    if (!text) return;
    s.dom.commentInput.value = "";
    const author = user;
    const p: LocalPost = { key: next(), author, text, pending: true };
    s.posts.push(p);
    s.postError = null;
    render();
    api.addComment(s.id, author, text).then(
      c => {
        if (!alive || sel !== s) return;
        p.pending = false;
        p.author = c.author;
        p.text = c.text;
        render();
      },
      err => {
        if (!alive || sel !== s) return;
        s.posts = s.posts.filter(x => x !== p);
        s.postError = `post error: ${message(err)}`;
        render();
      },
    );
  }

  function buildDetail(): DetailDom {
    const withSel = (fn: (s: Selection) => void) => () => {
      if (sel) fn(sel);
    };
    const status = h("div", { cls: "status" });
    const retry = h("button", { testid: "retry", text: "retry", onClick: withSel(loadDetail) });
    const assign = h("button", { testid: "assign", onClick: withSel(s => doAssign(s.id, false)) });
    const assignError = h("div", { testid: "assign-error", cls: "error" });
    const titleInput = h("input", { testid: "title-input" });
    titleInput.placeholder = "new title";
    titleInput.setAttribute("aria-label", "New title");
    onEnter(titleInput, withSel(doRename));
    const rename = h("button", { testid: "rename", text: "rename", onClick: withSel(doRename) });
    const renameError = h("div", { testid: "rename-error", cls: "error" });
    const close = h("button", { testid: "close", text: "close", onClick: withSel(s => doClose(s.id, false)) });
    const closeError = h("div", { testid: "close-error", cls: "error" });
    const labels = h("div", { testid: "labels", cls: "labels" });
    const labelInput = h("input", { testid: "label-input" });
    labelInput.placeholder = "label";
    labelInput.setAttribute("aria-label", "New label");
    onEnter(labelInput, withSel(addLabel));
    const addBtn = h("button", { testid: "add-label", text: "add label", onClick: withSel(addLabel) });
    const labelError = h("div", { testid: "label-error", cls: "error" });
    const comments = h("div", { testid: "comments", cls: "comments" });
    const commentInput = h("input", { testid: "comment-input" });
    commentInput.placeholder = "comment";
    commentInput.setAttribute("aria-label", "New comment");
    onEnter(commentInput, withSel(post));
    const postBtn = h("button", { testid: "post", text: "post", onClick: withSel(post) });
    const postError = h("div", { testid: "post-error", cls: "error" });
    const relatedSlot = h("div");
    const related = h("div", { testid: "related", cls: "related" });

    fill(
      detailEl,
      status,
      h("div", { cls: "row" }, retry),
      h("div", { cls: "row" }, assign, close),
      assignError,
      closeError,
      h("div", { cls: "row" }, titleInput, rename),
      renameError,
      h("h4", { text: "Labels" }),
      labels,
      h("div", { cls: "row" }, labelInput, addBtn),
      labelError,
      h("h4", { text: "Comments" }),
      comments,
      h("div", { cls: "row" }, commentInput, postBtn),
      postError,
      relatedSlot,
    );
    return {
      status, assign, assignError, titleInput, renameError, closeError, labels, labelInput, labelError,
      comments, commentInput, postError, relatedSlot, related,
    };
  }

  // ---- render ----
  function renderList() {
    filterOpen.setAttribute("aria-pressed", String(filter === "open"));
    filterClosed.setAttribute("aria-pressed", String(filter === "closed"));
    if (rowError === null) fill(rowErrorSlot);
    else fill(rowErrorSlot, h("div", { testid: "row-error", cls: "error", text: rowError }));

    if (list.s === "loading") return fill(listEl, `loading ${list.filter} issues`);
    if (list.s === "error") return fill(listEl, h("div", { cls: "error", text: `list error: ${list.msg}` }));
    const isOpen = list.filter === "open";
    const rows = list.base.filter(i => !(isOpen && pendingClose(i.id))).map(shown);
    if (rows.length === 0) return fill(listEl, h("div", { cls: "muted", text: `no ${list.filter} issues` }));
    fill(
      listEl,
      ...rows.map(issue => {
        const id = issue.id;
        const text = h("span", {
          testid: "issue",
          cls: "issue",
          text: `#${id} ${issue.title} (${issue.assignee ?? "unassigned"})`,
        });
        activatable(text, () => select(id));
        if (sel && sel.id === id) text.setAttribute("aria-current", "true");
        return h("div", { cls: "issue-row" },
          text,
          h("button", { testid: "row-assign", text: `assign to ${user}`, onClick: () => doAssign(id, true) }),
          isOpen && h("button", { testid: "row-close", text: "close", onClick: () => doClose(id, true) }),
        );
      }),
    );
  }

  function renderDetail() {
    if (!sel) {
      if (detailEl.dataset.empty !== "1") {
        fill(detailEl, h("div", { cls: "muted", text: "select an issue" }));
        detailEl.dataset.empty = "1";
      }
      return;
    }
    delete detailEl.dataset.empty;
    const s = sel;
    const d = s.dom;
    const id = s.id;

    // heading and body
    const st = s.detail;
    if (st.s === "loading") fill(d.status, `loading #${id}`);
    else if (st.s === "missing") fill(d.status, h("div", { cls: "error", text: `detail error: issue #${id} not found` }));
    else if (st.s === "error") fill(d.status, h("div", { cls: "error", text: `detail error: ${st.msg}` }));
    else {
      const title = shown({ id, title: st.data.title, assignee: null }).title;
      const heading = `#${id} ${title}`;
      const cur = d.status.querySelector("h3");
      const body = d.status.querySelector("p");
      if (cur && body) {
        setText(cur, heading);
        setText(body, st.data.body);
      } else fill(d.status, h("h3", { text: heading }), h("p", { cls: "body", text: st.data.body }));
    }

    setText(d.assign, `assign to ${user}`);
    setMessage(d.assignError, s.assignError);
    setMessage(d.renameError, s.renameError);
    setMessage(d.closeError, s.closeError);
    setMessage(d.postError, s.postError);
    setMessage(d.labelError, s.labelError);

    // labels
    const ls = s.labels;
    const labels = shownLabels(s);
    const labelNodes = labels.map(label =>
      h("span", { cls: "label" },
        h("span", { testid: "label", text: label }),
        h("button", { testid: "remove-label", text: `remove ${label}`, onClick: () => changeLabel(s, "remove", label) }),
      ),
    );
    if (ls.s === "loading") fill(d.labels, "loading labels", ...labelNodes);
    else if (ls.s === "error") fill(d.labels, h("div", { cls: "error", text: `labels error: ${ls.msg}` }), ...labelNodes);
    else fill(d.labels, ...(labelNodes.length ? labelNodes : [h("span", { cls: "muted", text: "no labels" })]));

    // comments
    const postRows = s.posts.map(p =>
      h("div", { testid: "comment", cls: "comment", text: `${p.author}: ${p.text}${p.pending ? " (sending…)" : ""}` }),
    );
    const cs = s.comments;
    if (cs.s === "loading") fill(d.comments, "loading comments", ...postRows);
    else if (cs.s === "error") fill(d.comments, h("div", { cls: "error", text: `comments error: ${cs.msg}` }), ...postRows);
    else {
      const rows = cs.base.map(c => h("div", { testid: "comment", cls: "comment", text: `${c.author}: ${c.text}` }));
      if (rows.length + postRows.length === 0) fill(d.comments, h("span", { cls: "muted", text: "no comments" }));
      else fill(d.comments, ...rows, ...postRows);
    }

    // related help, only once the issue has loaded
    if (st.s !== "ok") {
      fill(d.relatedSlot);
    } else {
      if (d.related.parentNode !== d.relatedSlot) fill(d.relatedSlot, h("h4", { text: "Related help" }), d.related);
      const r = s.related;
      if (r.s === "idle" || r.s === "loading") fill(d.related, "finding related help");
      else if (r.s === "error") fill(d.related, h("div", { cls: "error", text: `related help failed: ${r.msg}` }));
      else if (r.hits.length === 0) fill(d.related, h("span", { cls: "muted", text: "no related help" }));
      else {
        const all = r.hits;
        const q = r.q;
        fill(
          d.related,
          ...all.slice(0, 3).map(hit =>
            h("button", {
              testid: "related-hit",
              text: hit.name,
              onClick: () => ctx.openHelp({ query: q, hits: all, selectedId: hit.id }),
            }),
          ),
        );
      }
    }
  }

  function renderCount() {
    if (openBase) ctx.setCount(openBase.filter(i => !pendingClose(i.id)).length);
  }

  function render() {
    if (!alive) return;
    renderList();
    renderDetail();
    renderCount();
  }

  loadList();

  return () => {
    alive = false;
  };
}
