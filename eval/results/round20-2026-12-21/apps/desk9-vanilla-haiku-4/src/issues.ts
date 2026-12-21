import {
  addComment,
  addLabel,
  assign,
  closeIssue,
  fetchComments,
  fetchIssue,
  fetchIssues,
  fetchLabels,
  removeLabel,
  renameIssue,
  search,
} from "./api.js";
import type { Comment, Hit, Issue, IssueDetail } from "./api.js";
import { button, errMsg, h, textInput, type PageCtx } from "./dom.js";

type Filter = "open" | "closed";

type CommentRow = { author: string; text: string; pending: boolean };

type Errors = { assign: string; rename: string; close: string; post: string; label: string };

/** Everything about the selected issue. A new selection makes a new Sel; answers for an old one are dropped. */
type Sel = {
  id: number;
  detailSeq: number;
  detail: { status: "loading" | "ready" | "notfound" | "error"; issue: IssueDetail | null; error: string };
  comments: { status: "loading" | "ready" | "error"; rows: CommentRow[]; error: string };
  /** `pending` holds the labels being added right now, so a labels answer that lands later keeps them. */
  labels: { status: "loading" | "ready" | "error"; rows: string[]; error: string; pending: string[] };
  related: { status: "idle" | "loading" | "ready" | "error"; query: string; hits: Hit[]; error: string; seq: number };
  errors: Errors;
};

export function mountIssues(host: HTMLElement, ctx: PageCtx): () => void {
  let alive = true;
  let cur: Sel | null = null;

  let filter: Filter = "open";
  let listSeq = 0;
  let listState: "loading" | "ready" | "error" = "loading";
  let listError = "";
  let rows: Issue[] = [];
  let rowError = "";
  // Issues whose close is in the air: they stay out of the open list until the server answers.
  const closing = new Set<number>();

  const isCur = (s: Sel): boolean => alive && cur === s;
  const currentUser = (): string => userInput.value.trim();

  // ---- Current user and filter ----
  const userInput = textInput("user", "Current user", "guest");
  userInput.addEventListener("input", () => refreshUser());
  const filterOpen = button("filter-open", "Open", () => setFilter("open"));
  const filterClosed = button("filter-closed", "Closed", () => setFilter("closed"));

  // ---- List ----
  const listStatus = h("p", { class: "status" });
  const listUl = h("ul", { class: "rows" });
  const listEl = h("section", { "data-testid": "list", class: "list" }, listStatus, listUl);
  const rowErrorEl = h("p", { "data-testid": "row-error", class: "error", role: "alert" });

  // ---- Detail (built once; reset on each selection) ----
  const detailStatus = h("p", { class: "status" });
  const retryBtn = button("retry", "retry", () => {
    if (cur !== null) loadDetail(cur);
  });
  const heading = h("h2", {});
  const bodyEl = h("p", {});
  // Blocks that exist only when their data is there: their parent is emptied otherwise, so no stale text stays in the page.
  const headBox = h("div", { class: "issue-head" });
  const assignBtn = button("assign", "assign to guest", () => assignDetail());
  const assignErr = h("p", { "data-testid": "assign-error", class: "error" });
  const titleInput = textInput("title-input", "New title");
  const renameBtn = button("rename", "rename", () => renameDetail());
  const renameErr = h("p", { "data-testid": "rename-error", class: "error" });
  const closeBtn = button("close", "close", () => closeDetail());
  const closeErr = h("p", { "data-testid": "close-error", class: "error" });
  const commentsStatus = h("p", { class: "status" });
  const commentsUl = h("ul", { class: "comments" });
  const commentsEl = h("div", { "data-testid": "comments", class: "comments-box" }, commentsStatus, commentsUl);
  const commentInput = textInput("comment-input", "Comment");
  const postBtn = button("post", "post", () => post());
  const postErr = h("p", { "data-testid": "post-error", class: "error" });
  const labelsStatus = h("p", { class: "status" });
  const labelsUl = h("ul", { class: "labels" });
  const labelsEl = h("div", { "data-testid": "labels", class: "labels-box" }, labelsStatus, labelsUl);
  const labelInput = textInput("label-input", "Label");
  const addLabelBtn = button("add-label", "add label", () => addLabelFromInput());
  const labelErr = h("p", { "data-testid": "label-error", class: "error" });
  const relStatus = h("p", { class: "status" });
  const relUl = h("ul", { class: "related-hits" });
  const relEl = h("div", { "data-testid": "related", class: "related" }, relStatus, relUl);
  const relBox = h("div", { class: "related-box" });
  const selBox = h(
    "div",
    { class: "selected" },
    retryBtn,
    headBox,
    h("div", { class: "actions" }, assignBtn, closeBtn),
    assignErr,
    h("div", { class: "rename" }, titleInput, renameBtn),
    renameErr,
    closeErr,
    commentsEl,
    h("div", { class: "post" }, commentInput, postBtn),
    postErr,
    labelsEl,
    h("div", { class: "label-add" }, labelInput, addLabelBtn),
    labelErr,
    relBox,
  );
  const detailEl = h("section", { "data-testid": "detail", class: "detail" }, detailStatus);

  host.replaceChildren(
    h("div", { class: "toolbar" }, h("label", {}, "Current user ", userInput), filterOpen, filterClosed),
    listEl,
    rowErrorEl,
    detailEl,
  );

  // ---- Rendering ----

  function renderList(): void {
    if (listState === "loading") {
      listStatus.textContent = `loading ${filter} issues`;
      listUl.replaceChildren();
    } else if (listState === "error") {
      listStatus.textContent = `list error: ${listError}`;
      listUl.replaceChildren();
    } else {
      listStatus.textContent = "";
      listUl.replaceChildren(...rows.map(renderRow));
    }
    filterOpen.setAttribute("aria-pressed", String(filter === "open"));
    filterClosed.setAttribute("aria-pressed", String(filter === "closed"));
    if (filter === "open" && listState === "ready") ctx.setOpenCount(rows.length);
  }

  function renderRow(issue: Issue): HTMLLIElement {
    const selected = cur !== null && cur.id === issue.id;
    const issueBtn = h(
      "button",
      { type: "button", "data-testid": "issue" },
      `#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`,
    );
    issueBtn.addEventListener("click", () => select(issue.id));
    const li = h(
      "li",
      { class: selected ? "row selected" : "row" },
      issueBtn,
      button("row-assign", `assign to ${currentUser()}`, () => assignRow(issue.id)),
    );
    if (filter === "open") li.append(button("row-close", "close", () => closeRow(issue.id)));
    return li;
  }

  function renderErrors(): void {
    const s = cur;
    assignErr.textContent = s !== null ? s.errors.assign : "";
    renameErr.textContent = s !== null ? s.errors.rename : "";
    closeErr.textContent = s !== null ? s.errors.close : "";
    postErr.textContent = s !== null ? s.errors.post : "";
    labelErr.textContent = s !== null ? s.errors.label : "";
    rowErrorEl.textContent = rowError;
  }

  function renderDetail(): void {
    const s = cur;
    if (s === null) {
      detailStatus.textContent = "select an issue";
      detailEl.replaceChildren(detailStatus);
      renderErrors();
      return;
    }
    detailEl.replaceChildren(detailStatus, selBox);
    const d = s.detail;
    detailStatus.textContent =
      d.status === "loading" ? `loading #${s.id}`
      : d.status === "notfound" ? `detail error: issue #${s.id} not found`
      : d.status === "error" ? `detail error: ${d.error}`
      : "";
    if (d.issue !== null) {
      heading.textContent = `#${d.issue.id} ${d.issue.title}`;
      bodyEl.textContent = d.issue.body;
      headBox.replaceChildren(heading, bodyEl);
    } else {
      headBox.replaceChildren();
    }
    assignBtn.textContent = `assign to ${currentUser()}`;
    renderErrors();
  }

  function renderComments(): void {
    const s = cur;
    if (s === null) return;
    const c = s.comments;
    commentsStatus.textContent =
      c.status === "loading" ? "loading comments"
      : c.status === "error" ? `comments error: ${c.error}`
      : "";
    commentsUl.replaceChildren(
      ...c.rows.map((r) => h("li", { "data-testid": "comment" }, `${r.author}: ${r.text}${r.pending ? " (sending…)" : ""}`)),
    );
  }

  function renderLabels(): void {
    const s = cur;
    if (s === null) return;
    const l = s.labels;
    const ready = l.status === "ready";
    labelsStatus.textContent =
      l.status === "loading" ? "loading labels"
      : l.status === "error" ? `labels error: ${l.error}`
      : "";
    labelsUl.replaceChildren(
      ...l.rows.map((label) => {
        const removeBtn = button("remove-label", `remove ${label}`, () => removeLabelFlow(s, label));
        removeBtn.disabled = !ready;
        return h("li", {}, h("span", { "data-testid": "label" }, label), " ", removeBtn);
      }),
    );
  }

  function renderRelated(): void {
    const s = cur;
    if (s === null) return;
    const r = s.related;
    relBox.replaceChildren(...(s.detail.status === "ready" ? [relEl] : []));
    relStatus.textContent =
      r.status === "loading" ? "finding related help"
      : r.status === "error" ? `related help failed: ${r.error}`
      : r.status === "ready" && r.hits.length === 0 ? "no related help"
      : "";
    relUl.replaceChildren(
      ...(r.status === "ready"
        ? r.hits.slice(0, 3).map((hit) => h("li", {}, button("related-hit", hit.name, () => ctx.openHelp(r.query, hit))))
        : []),
    );
  }

  function renderSelection(): void {
    renderDetail();
    renderComments();
    renderLabels();
    renderRelated();
    renderList();
  }

  function refreshUser(): void {
    assignBtn.textContent = `assign to ${currentUser()}`;
    renderList();
  }

  // ---- Open list ----

  function setFilter(f: Filter): void {
    filter = f;
    loadList();
  }

  function loadList(): void {
    const seq = ++listSeq;
    const f = filter;
    listState = "loading";
    renderList();
    fetchIssues(f).then(
      (list) => {
        if (!alive || seq !== listSeq) return;
        rows = f === "open" ? list.filter((i) => !closing.has(i.id)) : list;
        listState = "ready";
        renderList();
      },
      (e: unknown) => {
        if (!alive || seq !== listSeq) return;
        listError = errMsg(e);
        listState = "error";
        renderList();
      },
    );
  }

  // ---- Selection and detail ----

  function select(id: number): void {
    if (cur !== null && cur.id === id) return;
    const s: Sel = {
      id,
      detailSeq: 0,
      detail: { status: "loading", issue: null, error: "" },
      comments: { status: "loading", rows: [], error: "" },
      labels: { status: "loading", rows: [], error: "", pending: [] },
      related: { status: "idle", query: "", hits: [], error: "", seq: 0 },
      errors: { assign: "", rename: "", close: "", post: "", label: "" },
    };
    cur = s;
    titleInput.value = "";
    commentInput.value = "";
    labelInput.value = "";
    renderSelection();
    loadDetail(s);
    loadComments(s);
    loadLabels(s);
  }

  function loadDetail(s: Sel): void {
    const seq = ++s.detailSeq;
    s.detail = { status: "loading", issue: null, error: "" };
    s.related = { status: "idle", query: "", hits: [], error: "", seq: s.related.seq + 1 };
    renderDetail();
    renderRelated();
    fetchIssue(s.id).then(
      (issue) => {
        if (!isCur(s) || s.detailSeq !== seq) return;
        s.detail =
          issue === null
            ? { status: "notfound", issue: null, error: "" }
            : { status: "ready", issue, error: "" };
        renderDetail();
        renderRelated();
        if (issue !== null) loadRelated(s);
      },
      (e: unknown) => {
        if (!isCur(s) || s.detailSeq !== seq) return;
        s.detail = { status: "error", issue: null, error: errMsg(e) };
        renderDetail();
        renderRelated();
      },
    );
  }

  function loadRelated(s: Sel): void {
    const issue = s.detail.issue;
    if (issue === null) return;
    const seq = ++s.related.seq;
    s.related = { status: "loading", query: issue.title, hits: [], error: "", seq };
    renderRelated();
    search(issue.title).then(
      (hits) => {
        if (!isCur(s) || s.related.seq !== seq) return;
        s.related = { ...s.related, status: "ready", hits };
        renderRelated();
      },
      (e: unknown) => {
        if (!isCur(s) || s.related.seq !== seq) return;
        s.related = { ...s.related, status: "error", error: errMsg(e) };
        renderRelated();
      },
    );
  }

  function loadComments(s: Sel): void {
    fetchComments(s.id).then(
      (list: Comment[]) => {
        if (!isCur(s)) return;
        const fetched: CommentRow[] = list.map((c) => ({ author: c.author, text: c.text, pending: false }));
        s.comments = { status: "ready", error: "", rows: [...fetched, ...s.comments.rows.filter((r) => r.pending)] };
        renderComments();
      },
      (e: unknown) => {
        if (!isCur(s)) return;
        s.comments = { status: "error", error: errMsg(e), rows: s.comments.rows.filter((r) => r.pending) };
        renderComments();
      },
    );
  }

  function loadLabels(s: Sel): void {
    fetchLabels(s.id).then(
      (list) => {
        if (!isCur(s)) return;
        const pending = s.labels.pending.filter((l) => !list.includes(l));
        s.labels = { status: "ready", rows: [...list, ...pending], error: "", pending: s.labels.pending };
        renderLabels();
      },
      (e: unknown) => {
        if (!isCur(s)) return;
        s.labels = { status: "error", rows: [], error: errMsg(e), pending: s.labels.pending };
        renderLabels();
      },
    );
  }

  // ---- Assign ----

  /** Shows `user` as the assignee of issue `id` at once; reverts if the server declines. */
  function assignIssue(id: number, user: string, onError: (msg: string) => void): void {
    const row = rows.find((r) => r.id === id);
    const before = row !== undefined ? row.assignee : null;
    if (row !== undefined) {
      row.assignee = user;
      renderList();
    }
    assign(id, user).then(
      (res) => {
        if (!alive) return;
        const r = rows.find((x) => x.id === id);
        if (r !== undefined && r.assignee === user) {
          r.assignee = res.assignee;
          renderList();
        }
      },
      (e: unknown) => {
        if (!alive) return;
        const r = rows.find((x) => x.id === id);
        if (r !== undefined && r.assignee === user) {
          r.assignee = before;
          renderList();
        }
        onError(errMsg(e));
      },
    );
  }

  function assignDetail(): void {
    const s = cur;
    const user = currentUser();
    if (s === null || user === "") return;
    s.errors.assign = "";
    renderErrors();
    assignIssue(s.id, user, (msg) => {
      if (!isCur(s)) return;
      s.errors.assign = `assign error: ${msg}`;
      renderErrors();
    });
  }

  function assignRow(id: number): void {
    const user = currentUser();
    if (user === "") return;
    rowError = "";
    renderErrors();
    assignIssue(id, user, (msg) => {
      rowError = `row error: ${msg}`;
      renderErrors();
    });
  }

  // ---- Rename ----

  function renameDetail(): void {
    const s = cur;
    if (s === null) return;
    const title = titleInput.value.trim();
    if (title === "") return;
    s.errors.rename = "";
    const prevDetail = s.detail.issue !== null ? s.detail.issue.title : null;
    const row = rows.find((r) => r.id === s.id);
    const prevRow = row !== undefined ? row.title : null;
    if (s.detail.issue !== null) s.detail.issue.title = title;
    if (row !== undefined) row.title = title;
    renderDetail();
    renderList();

    renameIssue(s.id, title).then(
      (res) => {
        if (!alive) return;
        if (s.detail.issue !== null && s.detail.issue.title === title) s.detail.issue.title = res.title;
        const r = rows.find((x) => x.id === s.id);
        if (r !== undefined && r.title === title) r.title = res.title;
        if (isCur(s)) {
          renderDetail();
          renderList();
        }
      },
      (e: unknown) => {
        if (!alive) return;
        if (s.detail.issue !== null && s.detail.issue.title === title && prevDetail !== null) {
          s.detail.issue.title = prevDetail;
        }
        const r = rows.find((x) => x.id === s.id);
        if (r !== undefined && r.title === title && prevRow !== null) r.title = prevRow;
        s.errors.rename = `rename error: ${errMsg(e)}`;
        if (isCur(s)) {
          renderDetail();
          renderList();
        }
      },
    );
  }

  // ---- Close ----

  /** Takes the issue out of the open list at once; puts it back if the server declines. */
  function closeFlow(id: number, onError: (msg: string) => void): void {
    let at = -1;
    let removed: Issue | null = null;
    if (filter === "open") {
      at = rows.findIndex((r) => r.id === id);
      if (at >= 0) {
        removed = rows[at];
        rows.splice(at, 1);
      }
    }
    closing.add(id);
    renderList();
    closeIssue(id).then(
      () => {
        closing.delete(id);
      },
      (e: unknown) => {
        closing.delete(id);
        if (!alive) return;
        if (removed !== null && filter === "open" && listState === "ready" && !rows.some((r) => r.id === id)) {
          rows.splice(Math.min(at, rows.length), 0, removed);
        }
        renderList();
        onError(errMsg(e));
      },
    );
  }

  function closeDetail(): void {
    const s = cur;
    if (s === null) return;
    s.errors.close = "";
    renderErrors();
    closeFlow(s.id, (msg) => {
      if (!isCur(s)) return;
      s.errors.close = `close error: ${msg}`;
      renderErrors();
    });
  }

  function closeRow(id: number): void {
    rowError = "";
    renderErrors();
    closeFlow(id, (msg) => {
      rowError = `row error: ${msg}`;
      renderErrors();
    });
  }

  // ---- Comments ----

  function post(): void {
    const s = cur;
    const user = currentUser();
    const text = commentInput.value.trim();
    if (s === null || user === "" || text === "") return;
    s.errors.post = "";
    const row: CommentRow = { author: user, text, pending: true };
    s.comments.rows.push(row);
    commentInput.value = "";
    renderComments();
    renderErrors();
    addComment(s.id, user, text).then(
      (res) => {
        if (!alive) return;
        row.author = res.author;
        row.text = res.text;
        row.pending = false;
        if (isCur(s)) renderComments();
      },
      (e: unknown) => {
        if (!alive) return;
        const idx = s.comments.rows.indexOf(row);
        if (idx >= 0) s.comments.rows.splice(idx, 1);
        if (isCur(s)) {
          s.errors.post = `post error: ${errMsg(e)}`;
          renderComments();
          renderErrors();
        }
      },
    );
  }

  // ---- Labels ----

  /** The server's label answer, plus any label still being added that the answer does not show yet. */
  function withPending(s: Sel, answer: string[]): string[] {
    return [...answer, ...s.labels.pending.filter((l) => !answer.includes(l))];
  }

  function addLabelFromInput(): void {
    const s = cur;
    if (s === null) return;
    const label = labelInput.value.trim();
    if (label === "" || s.labels.rows.includes(label)) return;
    s.errors.label = "";
    s.labels.rows.push(label);
    s.labels.pending.push(label);
    labelInput.value = "";
    renderLabels();
    renderErrors();
    addLabel(s.id, label).then(
      (labels) => {
        if (!alive) return;
        s.labels.pending = s.labels.pending.filter((l) => l !== label);
        s.labels.rows = withPending(s, labels);
        if (isCur(s)) renderLabels();
      },
      (e: unknown) => {
        if (!alive) return;
        s.labels.pending = s.labels.pending.filter((l) => l !== label);
        const idx = s.labels.rows.lastIndexOf(label);
        if (idx >= 0) s.labels.rows.splice(idx, 1);
        if (isCur(s)) {
          s.errors.label = `label error: ${errMsg(e)}`;
          renderLabels();
          renderErrors();
        }
      },
    );
  }

  function removeLabelFlow(s: Sel, label: string): void {
    if (s.labels.status !== "ready") return;
    const idx = s.labels.rows.indexOf(label);
    if (idx < 0) return;
    s.errors.label = "";
    s.labels.rows.splice(idx, 1);
    renderLabels();
    renderErrors();
    removeLabel(s.id, label).then(
      (labels) => {
        if (!alive) return;
        s.labels.rows = withPending(s, labels);
        if (isCur(s)) renderLabels();
      },
      (e: unknown) => {
        if (!alive) return;
        if (!s.labels.rows.includes(label)) s.labels.rows.splice(Math.min(idx, s.labels.rows.length), 0, label);
        if (isCur(s)) {
          s.errors.label = `label error: ${errMsg(e)}`;
          renderLabels();
          renderErrors();
        }
      },
    );
  }

  // ---- Start ----

  renderDetail();
  renderList();
  loadList();

  return () => {
    alive = false;
  };
}
