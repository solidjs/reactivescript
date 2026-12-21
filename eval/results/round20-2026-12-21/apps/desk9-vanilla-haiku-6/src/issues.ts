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
import type { Hit } from "./api.js";
import { compact, errMsg, h } from "./dom.js";
import type { Page, Shell } from "./shell.js";

type Filter = "open" | "closed";

interface Row {
  id: number;
  title: string;
  assignee: string | null;
  /** closed by a row or detail action and not yet confirmed as declined */
  hidden: boolean;
}

interface Entry {
  author: string;
  text: string;
  pending: boolean;
}

type ListState = { kind: "loading" } | { kind: "ready" } | { kind: "error"; message: string };
type DetailState =
  | { kind: "loading" }
  | { kind: "ready"; body: string }
  | { kind: "notfound" }
  | { kind: "error"; message: string };
type RelatedState = { kind: "loading" } | { kind: "ready"; hits: Hit[] } | { kind: "error"; message: string };
type SectionState = { kind: "loading" } | { kind: "ready" } | { kind: "error"; message: string };

interface DetailUi {
  root: HTMLElement;
  status: HTMLElement;
  retryBtn: HTMLButtonElement;
  content: HTMLElement;
  assignBtn: HTMLButtonElement;
  assignError: HTMLElement;
  titleInput: HTMLInputElement;
  renameBtn: HTMLButtonElement;
  renameError: HTMLElement;
  closeBtn: HTMLButtonElement;
  closeError: HTMLElement;
  related: HTMLElement;
  comments: HTMLElement;
  commentInput: HTMLInputElement;
  postBtn: HTMLButtonElement;
  postError: HTMLElement;
  labels: HTMLElement;
  labelInput: HTMLInputElement;
  addLabelBtn: HTMLButtonElement;
  labelError: HTMLElement;
}

interface Errors {
  assign: string;
  rename: string;
  close: string;
  post: string;
  label: string;
}

/** The issue selected in the detail pane. A new selection is a new Sel: old answers stop mattering. */
interface Sel {
  id: number;
  ui: DetailUi;
  /** the heading's title; null until the issue has loaded */
  title: string | null;
  /** renames in flight: while any, the server's title does not overwrite the one shown */
  renames: number;
  detail: DetailState;
  detailSeq: number;
  related: RelatedState;
  relatedSeq: number;
  comments: Entry[];
  commentsState: SectionState;
  labels: string[];
  labelsState: SectionState;
  errors: Errors;
}

function makeDetailUi(assignText: string): DetailUi {
  const status = h("p", { class: "status", "data-testid": "detail-status", role: "status" });
  const retryBtn = h("button", { type: "button", "data-testid": "retry" }, "retry");
  const content = h("div", { class: "issue-content" });

  const assignBtn = h("button", { type: "button", "data-testid": "assign" }, assignText);
  const assignError = h("p", { class: "error", "data-testid": "assign-error", role: "alert" });

  const titleInput = h("input", { type: "text", "data-testid": "title-input", "aria-label": "New title", autocomplete: "off" });
  const renameBtn = h("button", { type: "button", "data-testid": "rename" }, "rename");
  const renameError = h("p", { class: "error", "data-testid": "rename-error", role: "alert" });

  const closeBtn = h("button", { type: "button", "data-testid": "close" }, "close");
  const closeError = h("p", { class: "error", "data-testid": "close-error", role: "alert" });

  const related = h("div", { class: "related", "data-testid": "related" });

  const comments = h("div", { class: "comments", "data-testid": "comments" });
  const commentInput = h("input", { type: "text", "data-testid": "comment-input", "aria-label": "Comment", autocomplete: "off" });
  const postBtn = h("button", { type: "button", "data-testid": "post" }, "post");
  const postError = h("p", { class: "error", "data-testid": "post-error", role: "alert" });

  const labels = h("div", { class: "labels", "data-testid": "labels" });
  const labelInput = h("input", { type: "text", "data-testid": "label-input", "aria-label": "Label", autocomplete: "off" });
  const addLabelBtn = h("button", { type: "button", "data-testid": "add-label" }, "add label");
  const labelError = h("p", { class: "error", "data-testid": "label-error", role: "alert" });

  const root = h(
    "div",
    { class: "detail-inner" },
    h("div", { class: "detail-head" }, status, retryBtn),
    content,
    h("div", { class: "detail-row" }, assignBtn, assignError),
    h("div", { class: "detail-row" }, titleInput, renameBtn, renameError),
    h("div", { class: "detail-row" }, closeBtn, closeError),
    related,
    h("section", {}, h("h3", {}, "Comments"), comments, h("div", { class: "detail-row" }, commentInput, postBtn), postError),
    h("section", {}, h("h3", {}, "Labels"), labels, h("div", { class: "detail-row" }, labelInput, addLabelBtn), labelError),
  );

  return {
    root,
    status,
    retryBtn,
    content,
    assignBtn,
    assignError,
    titleInput,
    renameBtn,
    renameError,
    closeBtn,
    closeError,
    related,
    comments,
    commentInput,
    postBtn,
    postError,
    labels,
    labelInput,
    addLabelBtn,
    labelError,
  };
}

export function issuesPage(host: HTMLElement, shell: Shell): Page {
  let alive = true;
  let filter: Filter = "open";
  let listSeq = 0;
  let listState: ListState = { kind: "loading" };
  let rows: Row[] = [];
  let rowError = "";
  let sel: Sel | null = null;

  const userInput = h("input", { type: "text", "data-testid": "user", "aria-label": "Current user", value: "guest", autocomplete: "off" });
  const filterButtons: Record<Filter, HTMLButtonElement> = {
    open: h("button", { type: "button", "data-testid": "filter-open" }, "Open"),
    closed: h("button", { type: "button", "data-testid": "filter-closed" }, "Closed"),
  };
  const listStatus = h("p", { class: "status", role: "status" });
  const listItems = h("ul", { class: "plain issue-list" });
  const listBox = h("div", { class: "list", "data-testid": "list" }, listStatus, listItems);
  const rowErrorEl = h("p", { class: "error", "data-testid": "row-error", role: "alert" });
  const detailBox = h("section", { class: "detail", "data-testid": "detail" }, h("p", { class: "status" }, "select an issue"));

  host.replaceChildren(
    h(
      "div",
      { class: "issues" },
      h("div", { class: "toolbar" }, h("label", {}, "User ", userInput), h("div", { class: "segmented" }, filterButtons.open, filterButtons.closed)),
      rowErrorEl,
      h("div", { class: "split" }, listBox, detailBox),
    ),
  );

  userInput.addEventListener("input", onUserInput);
  filterButtons.open.addEventListener("click", () => setFilter("open"));
  filterButtons.closed.addEventListener("click", () => setFilter("closed"));

  function currentUser(): string {
    return userInput.value.trim();
  }

  function assignText(): string {
    return `assign to ${currentUser()}`;
  }

  function rowOf(id: number): Row | undefined {
    return rows.find((r) => r.id === id);
  }

  function renderFilter(): void {
    filterButtons.open.setAttribute("aria-pressed", String(filter === "open"));
    filterButtons.closed.setAttribute("aria-pressed", String(filter === "closed"));
  }

  function renderRowError(): void {
    rowErrorEl.textContent = rowError === "" ? "" : rowError;
  }

  function rowItem(r: Row): HTMLLIElement {
    const id = r.id;
    return h(
      "li",
      { class: "row" },
      h(
        "button",
        { type: "button", "data-testid": "issue", class: "issue", onclick: () => select(id) },
        `#${r.id} ${r.title} (${r.assignee ?? "unassigned"})`,
      ),
      h("button", { type: "button", "data-testid": "row-assign", onclick: () => rowAssign(id) }, assignText()),
      filter === "open"
        ? h("button", { type: "button", "data-testid": "row-close", onclick: () => rowClose(id) }, "close")
        : null,
    );
  }

  function renderList(): void {
    if (listState.kind === "loading") {
      listStatus.textContent = `loading ${filter} issues`;
      listItems.replaceChildren();
      return;
    }
    if (listState.kind === "error") {
      listStatus.textContent = `list error: ${listState.message}`;
      listItems.replaceChildren();
      return;
    }
    listStatus.textContent = "";
    listItems.replaceChildren(...rows.filter((r) => !r.hidden).map(rowItem));
  }

  function loadList(): void {
    const my = ++listSeq;
    const asked = filter;
    listState = { kind: "loading" };
    rows = [];
    renderList();
    fetchIssues(asked).then(
      (issues) => {
        if (!alive || my !== listSeq) return;
        rows = issues.map((i) => ({ id: i.id, title: i.title, assignee: i.assignee, hidden: false }));
        listState = { kind: "ready" };
        if (asked === "open") shell.setOpenCount(rows.length);
        renderList();
      },
      (e: unknown) => {
        if (!alive || my !== listSeq) return;
        rows = [];
        listState = { kind: "error", message: errMsg(e) };
        renderList();
      },
    );
  }

  function setFilter(f: Filter): void {
    if (f === filter && listState.kind !== "error") return;
    filter = f;
    renderFilter();
    loadList();
  }

  function onUserInput(): void {
    renderList();
    if (sel !== null) sel.ui.assignBtn.textContent = assignText();
  }

  // ---- row actions (shared by the list rows and the detail) ----

  /** Assign issue `id` to `user` at once; on a decline, restore the row and report the server's message. */
  function assignIssue(id: number, user: string, onFail: (message: string) => void): void {
    const row = rowOf(id);
    const before = row ? row.assignee : null;
    if (row) {
      row.assignee = user;
      renderList();
    }
    assign(id, user).then(
      () => {},
      (e: unknown) => {
        if (!alive) return;
        const r = rowOf(id);
        if (r && r.assignee === user) {
          r.assignee = before;
          renderList();
        }
        onFail(errMsg(e));
      },
    );
  }

  /** Close issue `id` at once: its open row leaves the list and the count drops by one. */
  function closeIssueRow(id: number, onFail: (message: string) => void): void {
    let counted = false;
    const row = rowOf(id);
    if (filter === "open" && row && !row.hidden) {
      row.hidden = true;
      counted = true;
      shell.adjustOpenCount(-1);
    }
    renderList();
    closeIssue(id).then(
      () => {},
      (e: unknown) => {
        if (counted) {
          const r = rowOf(id);
          if (r) r.hidden = false;
          shell.adjustOpenCount(1);
        }
        if (!alive) return;
        renderList();
        onFail(errMsg(e));
      },
    );
  }

  function rowAssign(id: number): void {
    const user = currentUser();
    if (user === "") return;
    rowError = "";
    renderRowError();
    assignIssue(id, user, (message) => {
      rowError = `row error: ${message}`;
      renderRowError();
    });
  }

  function rowClose(id: number): void {
    rowError = "";
    renderRowError();
    closeIssueRow(id, (message) => {
      rowError = `row error: ${message}`;
      renderRowError();
    });
  }

  // ---- selection and the detail pane ----

  function select(id: number): void {
    if (sel !== null && sel.id === id) return;
    const ui = makeDetailUi(assignText());
    const s: Sel = {
      id,
      ui,
      title: null,
      renames: 0,
      detail: { kind: "loading" },
      detailSeq: 0,
      related: { kind: "loading" },
      relatedSeq: 0,
      comments: [],
      commentsState: { kind: "loading" },
      labels: [],
      labelsState: { kind: "loading" },
      errors: { assign: "", rename: "", close: "", post: "", label: "" },
    };
    sel = s;
    wire(s);
    detailBox.replaceChildren(ui.root);
    renderDetail(s);
    renderComments(s);
    renderLabels(s);
    renderErrors(s);
    loadDetail(s);
    loadComments(s);
    loadLabels(s);
  }

  function wire(s: Sel): void {
    const u = s.ui;
    u.retryBtn.addEventListener("click", () => loadDetail(s));
    u.assignBtn.addEventListener("click", () => assignDetail(s));
    u.renameBtn.addEventListener("click", () => renameDetail(s));
    u.closeBtn.addEventListener("click", () => closeDetail(s));
    u.postBtn.addEventListener("click", () => postComment(s));
    u.addLabelBtn.addEventListener("click", () => addLabelDetail(s));
    u.titleInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") renameDetail(s);
    });
    u.commentInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") postComment(s);
    });
    u.labelInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") addLabelDetail(s);
    });
  }

  function renderErrors(s: Sel): void {
    s.ui.assignError.textContent = s.errors.assign;
    s.ui.renameError.textContent = s.errors.rename;
    s.ui.closeError.textContent = s.errors.close;
    s.ui.postError.textContent = s.errors.post;
    s.ui.labelError.textContent = s.errors.label;
  }

  function renderDetail(s: Sel): void {
    const d = s.detail;
    s.ui.status.textContent =
      d.kind === "loading"
        ? `loading #${s.id}`
        : d.kind === "notfound"
          ? `detail error: issue #${s.id} not found`
          : d.kind === "error"
            ? `detail error: ${d.message}`
            : "";
    if (d.kind === "ready" && s.title !== null) {
      s.ui.content.replaceChildren(h("h2", {}, `#${s.id} ${s.title}`), h("p", { class: "body" }, d.body));
    } else {
      s.ui.content.replaceChildren();
    }
    renderRelated(s);
  }

  function loadDetail(s: Sel): void {
    const my = ++s.detailSeq;
    s.detail = { kind: "loading" };
    renderDetail(s);
    fetchIssue(s.id).then(
      (issue) => {
        if (!alive || sel !== s || my !== s.detailSeq) return;
        if (issue === null) {
          s.detail = { kind: "notfound" };
          renderDetail(s);
          return;
        }
        s.detail = { kind: "ready", body: issue.body };
        if (s.renames === 0) s.title = issue.title;
        renderDetail(s);
        loadRelated(s, issue.title);
      },
      (e: unknown) => {
        if (!alive || sel !== s || my !== s.detailSeq) return;
        s.detail = { kind: "error", message: errMsg(e) };
        renderDetail(s);
      },
    );
  }

  function renderRelated(s: Sel): void {
    const box = s.ui.related;
    if (s.detail.kind !== "ready") {
      box.replaceChildren();
      return;
    }
    const r = s.related;
    const children: Node[] =
      r.kind === "loading"
        ? [h("p", { class: "status" }, "finding related help")]
        : r.kind === "error"
          ? [h("p", { class: "error" }, `related help failed: ${r.message}`)]
          : r.hits.length === 0
            ? [h("p", { class: "status" }, "no related help")]
            : r.hits.map((hit) =>
                h(
                  "button",
                  { type: "button", "data-testid": "related-hit", onclick: () => shell.openHelp(s.title ?? "", hit.id) },
                  hit.name,
                ),
              );
    box.replaceChildren(...children);
  }

  function loadRelated(s: Sel, title: string): void {
    const my = ++s.relatedSeq;
    s.related = { kind: "loading" };
    renderRelated(s);
    search(title).then(
      (hits) => {
        if (!alive || sel !== s || my !== s.relatedSeq) return;
        s.related = { kind: "ready", hits: hits.slice(0, 3) };
        renderRelated(s);
      },
      (e: unknown) => {
        if (!alive || sel !== s || my !== s.relatedSeq) return;
        s.related = { kind: "error", message: errMsg(e) };
        renderRelated(s);
      },
    );
  }

  function assignDetail(s: Sel): void {
    const user = currentUser();
    if (user === "") return;
    s.errors.assign = "";
    renderErrors(s);
    assignIssue(s.id, user, (message) => {
      if (sel !== s) return;
      s.errors.assign = message;
      renderErrors(s);
    });
  }

  function renameDetail(s: Sel): void {
    const title = s.ui.titleInput.value.trim();
    if (title === "") return;
    const previous = s.title;
    const row = rowOf(s.id);
    const rowPrevious = row ? row.title : undefined;
    s.errors.rename = "";
    s.renames += 1;
    s.title = title;
    if (row) row.title = title;
    renderList();
    renderDetail(s);
    renderErrors(s);
    renameIssue(s.id, title).then(
      () => {
        s.renames -= 1;
      },
      (e: unknown) => {
        s.renames -= 1;
        if (!alive) return;
        const r = rowOf(s.id);
        if (r && r.title === title && rowPrevious !== undefined) r.title = rowPrevious;
        if (s.title === title) s.title = previous;
        renderList();
        if (sel !== s) return;
        s.errors.rename = `rename error: ${errMsg(e)}`;
        renderDetail(s);
        renderErrors(s);
      },
    );
  }

  function closeDetail(s: Sel): void {
    s.errors.close = "";
    renderErrors(s);
    closeIssueRow(s.id, (message) => {
      if (sel !== s) return;
      s.errors.close = `close error: ${message}`;
      renderErrors(s);
    });
  }

  // ---- comments ----

  function renderComments(s: Sel): void {
    const st = s.commentsState;
    const statusText =
      st.kind === "loading" ? "loading comments" : st.kind === "error" ? `comments error: ${st.message}` : "";
    s.ui.comments.replaceChildren(
      ...compact([
        statusText === "" ? null : h("p", { class: "status" }, statusText),
        h(
          "ul",
          { class: "plain" },
          ...s.comments.map((e) =>
            h("li", { "data-testid": "comment" }, `${e.author}: ${e.text}${e.pending ? " (sending…)" : ""}`),
          ),
        ),
      ]),
    );
  }

  function loadComments(s: Sel): void {
    fetchComments(s.id).then(
      (list) => {
        if (!alive || sel !== s) return;
        const posting = s.comments.filter((e) => e.pending);
        s.comments = [...list.map((c) => ({ author: c.author, text: c.text, pending: false })), ...posting];
        s.commentsState = { kind: "ready" };
        renderComments(s);
      },
      (e: unknown) => {
        if (!alive || sel !== s) return;
        s.commentsState = { kind: "error", message: errMsg(e) };
        renderComments(s);
      },
    );
  }

  function postComment(s: Sel): void {
    const text = s.ui.commentInput.value.trim();
    const author = currentUser();
    if (text === "" || author === "") return;
    s.errors.post = "";
    const entry: Entry = { author, text, pending: true };
    s.comments.push(entry);
    s.ui.commentInput.value = "";
    renderComments(s);
    renderErrors(s);
    addComment(s.id, author, text).then(
      () => {
        if (!alive) return;
        entry.pending = false;
        if (sel === s) renderComments(s);
      },
      (e: unknown) => {
        if (!alive) return;
        const i = s.comments.indexOf(entry);
        if (i >= 0) s.comments.splice(i, 1);
        if (sel !== s) return;
        s.errors.post = `post error: ${errMsg(e)}`;
        renderComments(s);
        renderErrors(s);
      },
    );
  }

  // ---- labels ----

  function renderLabels(s: Sel): void {
    const st = s.labelsState;
    const statusText = st.kind === "loading" ? "loading labels" : st.kind === "error" ? `labels error: ${st.message}` : "";
    s.ui.labels.replaceChildren(
      ...compact([
        statusText === "" ? null : h("p", { class: "status" }, statusText),
        h(
          "ul",
          { class: "chips" },
          ...s.labels.map((label) =>
            h(
              "li",
              {},
              h("span", { "data-testid": "label" }, label),
              " ",
              h(
                "button",
                { type: "button", "data-testid": "remove-label", onclick: () => removeLabelDetail(s, label) },
                `remove ${label}`,
              ),
            ),
          ),
        ),
      ]),
    );
  }

  function loadLabels(s: Sel): void {
    fetchLabels(s.id).then(
      (list) => {
        if (!alive || sel !== s) return;
        s.labels = [...list];
        s.labelsState = { kind: "ready" };
        renderLabels(s);
      },
      (e: unknown) => {
        if (!alive || sel !== s) return;
        s.labelsState = { kind: "error", message: errMsg(e) };
        renderLabels(s);
      },
    );
  }

  function addLabelDetail(s: Sel): void {
    const label = s.ui.labelInput.value.trim();
    if (label === "" || s.labelsState.kind === "loading") return;
    if (s.labels.includes(label)) return;
    s.errors.label = "";
    s.labels.push(label);
    s.ui.labelInput.value = "";
    renderLabels(s);
    renderErrors(s);
    addLabel(s.id, label).then(
      () => {},
      (e: unknown) => {
        if (!alive) return;
        const i = s.labels.lastIndexOf(label);
        if (i >= 0) s.labels.splice(i, 1);
        if (sel !== s) return;
        s.errors.label = `label error: ${errMsg(e)}`;
        renderLabels(s);
        renderErrors(s);
      },
    );
  }

  function removeLabelDetail(s: Sel, label: string): void {
    const i = s.labels.indexOf(label);
    if (i < 0) return;
    s.errors.label = "";
    s.labels.splice(i, 1);
    renderLabels(s);
    renderErrors(s);
    removeLabel(s.id, label).then(
      () => {},
      (e: unknown) => {
        if (!alive) return;
        s.labels.splice(Math.min(i, s.labels.length), 0, label);
        if (sel !== s) return;
        s.errors.label = `label error: ${errMsg(e)}`;
        renderLabels(s);
        renderErrors(s);
      },
    );
  }

  // ---- start ----

  renderFilter();
  loadList();

  return {
    dispose() {
      alive = false;
    },
  };
}
