import * as api from "./api.js";
import type { Comment, Hit, Issue, IssueDetail } from "./api.js";
import type { AppContext, Page } from "./context.js";
import { button, el, errorMessage, fill, onEnter, textInput } from "./dom.js";

type Filter = "open" | "closed";

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; rows: Issue[] };

type DetailState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "notfound" }
  | { status: "ok"; issue: IssueDetail };

type CommentsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; comments: Comment[] };

type LabelsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; labels: string[] };

type RelatedState =
  | { status: "loading"; query: string }
  | { status: "error"; query: string; message: string }
  | { status: "ok"; query: string; hits: Hit[] };

type OpKind = "assign" | "rename" | "close";

/** An optimistic issue change in flight. */
type Op = { seq: number; id: number; kind: OpKind; value: string };

type Posted = { seq: number; author: string; text: string; sending: boolean };
type LabelOp = { seq: number; kind: "add" | "remove"; label: string };

type Errors = { assign: string; rename: string; close: string; post: string; label: string };

type Selection = {
  id: number;
  detail: DetailState;
  detailReq: number;
  comments: CommentsState;
  commentsReq: number;
  posted: Posted[];
  labels: LabelsState;
  labelsReq: number;
  labelOps: LabelOp[];
  labelBaseSeq: number;
  related: RelatedState | null;
  relatedReq: number;
  errors: Errors;
  // DOM owned by this selection
  titleInput: HTMLInputElement;
  commentInput: HTMLInputElement;
  labelInput: HTMLInputElement;
  head: HTMLElement;
  actions: HTMLElement;
  errorsBox: HTMLElement;
  commentsBox: HTMLElement;
  labelsBox: HTMLElement;
  relatedBox: HTMLElement;
};

export function mountIssues(root: HTMLElement, ctx: AppContext): Page {
  let alive = true;
  let seq = 0;
  const next = () => ++seq;

  let filter: Filter = "open";
  let list: ListState = { status: "loading" };
  let listReq = 0;
  /** in-flight optimistic changes, in start order */
  let ops: Op[] = [];
  /** per issue+kind: the seq of the latest-started change the server accepted */
  const accepted = new Map<string, number>();
  let rowError = "";
  let sel: Selection | null = null;

  // ---- static layout ----
  const userInput = textInput("user", "guest", "Current user");
  const filterOpen = button("filter-open", "Open", () => setFilter("open"));
  const filterClosed = button("filter-closed", "Closed", () => setFilter("closed"));
  const listBox = el("div", { testid: "list", "aria-live": "polite" });
  const rowErrorBox = el("div", { testid: "row-error", class: "error", role: "alert" });
  const detailBox = el("div", { testid: "detail" });

  fill(
    root,
    el(
      "div",
      { class: "issues" },
      el(
        "section",
        {},
        el("label", {}, "User ", userInput),
        el("div", { class: "section" }, filterOpen, " ", filterClosed),
        rowErrorBox,
        listBox,
      ),
      el("section", {}, detailBox),
    ),
  );

  userInput.addEventListener("input", () => {
    renderList();
    renderActions();
  });

  // ---- optimistic fold ----
  const key = (id: number, kind: OpKind) => `${id}:${kind}`;
  const live = (id: number, kind: OpKind) =>
    ops.filter(o => o.id === id && o.kind === kind && o.seq > (accepted.get(key(id, kind)) ?? 0));
  const latest = (id: number, kind: OpKind): Op | undefined => {
    const l = live(id, kind);
    return l[l.length - 1];
  };
  const shownTitle = (id: number, base: string) => latest(id, "rename")?.value ?? base;
  const isClosing = (id: number) => live(id, "close").length > 0;

  function displayedRows(): Issue[] | null {
    if (list.status !== "ok") return null;
    return list.rows
      .filter(r => !(filter === "open" && isClosing(r.id)))
      .map(r => ({
        id: r.id,
        title: shownTitle(r.id, r.title),
        assignee: latest(r.id, "assign")?.value ?? r.assignee,
      }));
  }

  // ---- list ----
  function loadList(fresh = true): void {
    const req = (listReq = next());
    list = { status: "loading" };
    renderList();
    api.fetchIssues(filter).then(
      rows => {
        if (!alive || req !== listReq) return;
        list = { status: "ok", rows };
        renderList(fresh);
      },
      err => {
        if (!alive || req !== listReq) return;
        list = { status: "error", message: errorMessage(err) };
        renderList();
      },
    );
  }

  function setFilter(f: Filter): void {
    if (f === filter) return;
    filter = f;
    loadList();
  }

  function renderList(fresh = false): void {
    filterOpen.setAttribute("aria-pressed", String(filter === "open"));
    filterClosed.setAttribute("aria-pressed", String(filter === "closed"));
    rowErrorBox.textContent = rowError;
    if (list.status === "loading") {
      fill(listBox, el("p", { class: "muted" }, `loading ${filter} issues`));
      return;
    }
    if (list.status === "error") {
      fill(listBox, el("p", { class: "error" }, `list error: ${list.message}`));
      return;
    }
    const rows = displayedRows() ?? [];
    const user = userInput.value;
    const ul = el("ul");
    for (const r of rows) {
      const issue = el(
        "button",
        { type: "button", testid: "issue", class: sel?.id === r.id ? "issue selected" : "issue" },
        `#${r.id} ${r.title} (${r.assignee ?? "unassigned"})`,
      );
      if (sel?.id === r.id) issue.setAttribute("aria-current", "true");
      issue.addEventListener("click", () => select(r.id));
      const li = el("li", { class: "row" }, issue, button("row-assign", `assign to ${user}`, () => startAssign(r.id, "row")));
      if (filter === "open") li.appendChild(button("row-close", "close", () => startClose(r.id, "row")));
      ul.appendChild(li);
    }
    fill(listBox, rows.length ? ul : el("p", { class: "muted" }, `no ${filter} issues`));
    if (filter === "open") ctx.setOpenCount(rows.length, fresh);
  }

  function renderAll(): void {
    renderList();
    renderDetail();
  }

  // ---- issue changes ----
  type Origin = "detail" | "row";

  function settle(op: Op, ok: boolean): void {
    ops = ops.filter(o => o !== op);
    if (!ok) return;
    const k = key(op.id, op.kind);
    if (op.seq <= (accepted.get(k) ?? 0)) return; // a later change already won
    accepted.set(k, op.seq);
    if (list.status === "ok") {
      if (op.kind === "close") {
        if (filter === "open") list = { status: "ok", rows: list.rows.filter(r => r.id !== op.id) };
      } else {
        list = {
          status: "ok",
          rows: list.rows.map(r =>
            r.id !== op.id ? r : op.kind === "assign" ? { ...r, assignee: op.value } : { ...r, title: op.value },
          ),
        };
      }
    }
    if (op.kind === "rename" && sel?.id === op.id && sel.detail.status === "ok") {
      sel.detail = { status: "ok", issue: { ...sel.detail.issue, title: op.value } };
    }
  }

  function fail(origin: Origin, s: Selection | null, kind: keyof Errors, err: unknown): void {
    const message = errorMessage(err);
    if (origin === "row") rowError = `row error: ${message}`;
    else if (s && sel === s) s.errors[kind] = `${kind} error: ${message}`;
  }

  function begin(origin: Origin, kind: keyof Errors): Selection | null {
    if (origin === "row") rowError = "";
    else if (sel) sel.errors[kind] = "";
    return origin === "detail" ? sel : null;
  }

  function startAssign(id: number, origin: Origin): void {
    const user = userInput.value;
    if (!user.trim()) return;
    const s = begin(origin, "assign");
    const op: Op = { seq: next(), id, kind: "assign", value: user };
    ops.push(op);
    renderAll();
    api.assign(id, user).then(
      res => {
        if (!alive) return;
        settle({ ...op, value: res?.assignee ?? user }, true);
        ops = ops.filter(o => o !== op);
        renderAll();
      },
      err => {
        if (!alive) return;
        settle(op, false);
        fail(origin, s, "assign", err);
        renderAll();
      },
    );
  }

  function startRename(): void {
    const s = sel;
    if (!s) return;
    const title = s.titleInput.value.trim();
    if (!title) return;
    begin("detail", "rename");
    const op: Op = { seq: next(), id: s.id, kind: "rename", value: title };
    ops.push(op);
    renderAll();
    api.renameIssue(s.id, title).then(
      res => {
        if (!alive) return;
        settle({ ...op, value: res?.title ?? title }, true);
        ops = ops.filter(o => o !== op);
        renderAll();
      },
      err => {
        if (!alive) return;
        settle(op, false);
        fail("detail", s, "rename", err);
        renderAll();
      },
    );
  }

  function startClose(id: number, origin: Origin): void {
    const s = begin(origin, "close");
    const before = displayedRows();
    const countedDown = filter === "open" && before !== null && before.some(r => r.id === id) && !isClosing(id);
    const epoch = ctx.countEpoch();
    const op: Op = { seq: next(), id, kind: "close", value: "" };
    ops.push(op);
    renderAll();
    api.closeIssue(id).then(
      () => {
        if (!alive) return;
        settle(op, true);
        renderAll();
      },
      err => {
        const showingOpen = alive && filter === "open" && list.status === "ok";
        if (!showingOpen && countedDown && ctx.countEpoch() === epoch) ctx.adjustOpenCount(1);
        if (!alive) return;
        settle(op, false);
        fail(origin, s, "close", err);
        renderAll();
      },
    );
  }

  // ---- selection ----
  function select(id: number): void {
    if (sel?.id === id) return;
    const s: Selection = {
      id,
      detail: { status: "loading" },
      detailReq: 0,
      comments: { status: "loading" },
      commentsReq: 0,
      posted: [],
      labels: { status: "loading" },
      labelsReq: 0,
      labelOps: [],
      labelBaseSeq: 0,
      related: null,
      relatedReq: 0,
      errors: { assign: "", rename: "", close: "", post: "", label: "" },
      titleInput: textInput("title-input", "", "New title"),
      commentInput: textInput("comment-input", "", "Comment"),
      labelInput: textInput("label-input", "", "Label"),
      head: el("div", { class: "section" }),
      actions: el("div", { class: "section" }),
      errorsBox: el("div", { class: "error", role: "alert" }),
      commentsBox: el("div", { testid: "comments" }),
      labelsBox: el("div", { testid: "labels" }),
      relatedBox: el("div"),
    };
    sel = s;
    onEnter(s.titleInput, startRename);
    onEnter(s.commentInput, startPost);
    onEnter(s.labelInput, startAddLabel);

    const retry = button("retry", "retry", () => loadDetail(s));
    fill(
      detailBox,
      el("div", { class: "section" }, retry),
      s.head,
      s.actions,
      el("div", { class: "section" }, s.titleInput, " ", button("rename", "rename", startRename)),
      s.errorsBox,
      el(
        "div",
        { class: "section" },
        el("h3", {}, "Labels"),
        s.labelsBox,
        s.labelInput,
        " ",
        button("add-label", "add label", startAddLabel),
      ),
      el(
        "div",
        { class: "section" },
        el("h3", {}, "Comments"),
        s.commentsBox,
        s.commentInput,
        " ",
        button("post", "post", startPost),
      ),
      s.relatedBox,
    );

    loadDetail(s);
    loadComments(s);
    loadLabels(s);
    renderList();
  }

  const current = (s: Selection) => alive && sel === s;

  function loadDetail(s: Selection): void {
    const req = (s.detailReq = next());
    s.detail = { status: "loading" };
    renderDetail();
    api.fetchIssue(s.id).then(
      issue => {
        if (!current(s) || req !== s.detailReq) return;
        s.detail = issue ? { status: "ok", issue } : { status: "notfound" };
        if (issue) loadRelated(s, issue.title);
        renderDetail();
      },
      err => {
        if (!current(s) || req !== s.detailReq) return;
        s.detail = { status: "error", message: errorMessage(err) };
        renderDetail();
      },
    );
  }

  function loadComments(s: Selection): void {
    const req = (s.commentsReq = next());
    s.comments = { status: "loading" };
    api.fetchComments(s.id).then(
      comments => {
        if (!current(s) || req !== s.commentsReq) return;
        s.comments = { status: "ok", comments };
        renderComments();
      },
      err => {
        if (!current(s) || req !== s.commentsReq) return;
        s.comments = { status: "error", message: errorMessage(err) };
        renderComments();
      },
    );
  }

  function loadLabels(s: Selection): void {
    const req = (s.labelsReq = next());
    s.labels = { status: "loading" };
    api.fetchLabels(s.id).then(
      labels => {
        if (!current(s) || req !== s.labelsReq) return;
        s.labels = { status: "ok", labels };
        renderLabels();
      },
      err => {
        if (!current(s) || req !== s.labelsReq) return;
        s.labels = { status: "error", message: errorMessage(err) };
        renderLabels();
      },
    );
  }

  function loadRelated(s: Selection, query: string): void {
    const req = (s.relatedReq = next());
    s.related = { status: "loading", query };
    api.search(query).then(
      hits => {
        if (!current(s) || req !== s.relatedReq) return;
        s.related = { status: "ok", query, hits };
        renderRelated();
      },
      err => {
        if (!current(s) || req !== s.relatedReq) return;
        s.related = { status: "error", query, message: errorMessage(err) };
        renderRelated();
      },
    );
  }

  // ---- comments ----
  function startPost(): void {
    const s = sel;
    if (!s) return;
    const text = s.commentInput.value.trim();
    if (!text) return;
    const author = userInput.value;
    s.errors.post = "";
    s.commentInput.value = "";
    const p: Posted = { seq: next(), author, text, sending: true };
    s.posted.push(p);
    renderDetail();
    api.addComment(s.id, author, text).then(
      c => {
        if (!current(s)) return;
        p.sending = false;
        if (c) {
          p.author = c.author;
          p.text = c.text;
        }
        renderComments();
      },
      err => {
        if (!current(s)) return;
        s.posted = s.posted.filter(x => x !== p);
        s.errors.post = `post error: ${errorMessage(err)}`;
        renderDetail();
      },
    );
  }

  // ---- labels ----
  function shownLabels(s: Selection): string[] {
    let labels = s.labels.status === "ok" ? [...s.labels.labels] : [];
    for (const op of s.labelOps) {
      if (op.kind === "add") {
        if (!labels.includes(op.label)) labels.push(op.label);
      } else labels = labels.filter(l => l !== op.label);
    }
    return labels;
  }

  function changeLabel(s: Selection, kind: "add" | "remove", label: string): void {
    s.errors.label = "";
    const op: LabelOp = { seq: next(), kind, label };
    s.labelOps.push(op);
    renderDetail();
    const call = kind === "add" ? api.addLabel(s.id, label) : api.removeLabel(s.id, label);
    call.then(
      labels => {
        if (!current(s)) return;
        s.labelOps = s.labelOps.filter(o => o !== op);
        if (Array.isArray(labels) && op.seq > s.labelBaseSeq) {
          s.labelBaseSeq = op.seq;
          s.labels = { status: "ok", labels };
          s.labelsReq = next(); // an older fetch must not overwrite this answer
        }
        renderLabels();
      },
      err => {
        if (!current(s)) return;
        s.labelOps = s.labelOps.filter(o => o !== op);
        s.errors.label = `label error: ${errorMessage(err)}`;
        renderDetail();
      },
    );
  }

  function startAddLabel(): void {
    const s = sel;
    if (!s) return;
    const label = s.labelInput.value.trim();
    if (!label) return;
    const pendingAdds = s.labelOps.filter(o => o.kind === "add").map(o => o.label);
    if (shownLabels(s).includes(label) || (s.labels.status !== "ok" && pendingAdds.includes(label))) {
      s.labelInput.value = "";
      return;
    }
    s.labelInput.value = "";
    changeLabel(s, "add", label);
  }

  // ---- detail rendering ----
  function renderDetail(): void {
    const s = sel;
    if (!s) {
      fill(detailBox, el("p", { class: "muted" }, "select an issue"));
      return;
    }
    renderHead();
    renderActions();
    renderErrors();
    renderComments();
    renderLabels();
    renderRelated();
  }

  function renderHead(): void {
    const s = sel;
    if (!s) return;
    const d = s.detail;
    if (d.status === "loading") fill(s.head, el("p", { class: "muted" }, `loading #${s.id}`));
    else if (d.status === "notfound") fill(s.head, el("p", { class: "error" }, `detail error: issue #${s.id} not found`));
    else if (d.status === "error") fill(s.head, el("p", { class: "error" }, `detail error: ${d.message}`));
    else
      fill(
        s.head,
        el("h2", {}, `#${d.issue.id} ${shownTitle(d.issue.id, d.issue.title)}`),
        el("p", {}, d.issue.body),
      );
  }

  function renderActions(): void {
    const s = sel;
    if (!s) return;
    const id = s.id;
    fill(
      s.actions,
      button("assign", `assign to ${userInput.value}`, () => startAssign(id, "detail")),
      " ",
      button("close", "close", () => startClose(id, "detail")),
    );
  }

  function renderErrors(): void {
    const s = sel;
    if (!s) return;
    const e = s.errors;
    fill(s.errorsBox, ...[e.assign, e.rename, e.close, e.post, e.label].filter(Boolean).map(m => el("p", {}, m)));
  }

  function renderComments(): void {
    const s = sel;
    if (!s) return;
    const c = s.comments;
    const ul = el("ul");
    if (c.status === "ok") for (const x of c.comments) ul.appendChild(el("li", { testid: "comment" }, `${x.author}: ${x.text}`));
    for (const p of s.posted)
      ul.appendChild(el("li", { testid: "comment" }, `${p.author}: ${p.text}${p.sending ? " (sending…)" : ""}`));
    fill(
      s.commentsBox,
      c.status === "loading" && el("p", { class: "muted" }, "loading comments"),
      c.status === "error" && el("p", { class: "error" }, `comments error: ${c.message}`),
      ul,
    );
  }

  function renderLabels(): void {
    const s = sel;
    if (!s) return;
    const st = s.labels;
    if (st.status === "loading") {
      fill(s.labelsBox, el("p", { class: "muted" }, "loading labels"));
      return;
    }
    if (st.status === "error") {
      fill(s.labelsBox, el("p", { class: "error" }, `labels error: ${st.message}`));
      return;
    }
    const ul = el("ul");
    for (const label of shownLabels(s)) {
      ul.appendChild(
        el(
          "li",
          { class: "row" },
          el("span", { testid: "label", class: "label" }, label),
          button("remove-label", `remove ${label}`, () => changeLabel(s, "remove", label)),
        ),
      );
    }
    fill(s.labelsBox, ul);
  }

  function renderRelated(): void {
    const s = sel;
    if (!s) return;
    const r = s.related;
    if (s.detail.status !== "ok" || !r) {
      s.relatedBox.removeAttribute("data-testid");
      fill(s.relatedBox);
      return;
    }
    s.relatedBox.setAttribute("data-testid", "related");
    s.relatedBox.className = "section";
    const heading = el("h3", {}, "Related help");
    if (r.status === "loading") fill(s.relatedBox, heading, el("p", { class: "muted" }, "finding related help"));
    else if (r.status === "error") fill(s.relatedBox, heading, el("p", { class: "error" }, `related help failed: ${r.message}`));
    else if (r.hits.length === 0) fill(s.relatedBox, heading, el("p", { class: "muted" }, "no related help"));
    else {
      const hits = r.hits;
      const query = r.query;
      fill(
        s.relatedBox,
        heading,
        el(
          "ul",
          {},
          ...hits.slice(0, 3).map(h =>
            el("li", {}, button("related-hit", h.name, () => ctx.openHelp({ query, hits, selectedId: h.id }))),
          ),
        ),
      );
    }
  }

  renderDetail();
  loadList();

  return {
    dispose() {
      alive = false;
    },
  };
}
