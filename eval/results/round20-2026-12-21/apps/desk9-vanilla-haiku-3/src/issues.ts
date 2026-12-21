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
import type { Comment, Hit, Issue } from "./api.js";
import { attempt, messageOf, type App } from "./app.js";
import { h } from "./dom.js";

type Filter = "open" | "closed";
type Status = "loading" | "ready" | "error";
type Load = "loading" | "loaded" | "notfound" | "error";

interface Sending {
  key: number;
  author: string;
  text: string;
}

interface Related {
  status: "idle" | "loading" | "ready" | "error";
  error: string;
  hits: Hit[];
}

/** State of one selected issue. A new selection makes a new Detail, so old answers never reach the screen. */
interface Detail {
  id: number;
  load: Load;
  loadError: string;
  title: string;
  body: string;
  errors: { assign: string; rename: string; close: string; post: string; label: string };
  comments: { status: Status; error: string; items: Comment[] };
  sending: Sending[];
  labels: { status: Status; error: string; items: string[] };
  related: Related;
}

/** The DOM of the selected issue. Inputs live here, so re-rendering text never wipes what the user typed. */
interface View {
  root: HTMLElement;
  status: HTMLElement;
  heading: HTMLElement;
  body: HTMLElement;
  assignBtn: HTMLButtonElement;
  assignError: HTMLElement;
  titleInput: HTMLInputElement;
  renameError: HTMLElement;
  closeError: HTMLElement;
  commentStatus: HTMLElement;
  commentList: HTMLElement;
  commentInput: HTMLInputElement;
  postError: HTMLElement;
  labelStatus: HTMLElement;
  labelList: HTMLElement;
  labelInput: HTMLInputElement;
  labelError: HTMLElement;
  related: HTMLElement;
}

interface Removed {
  index: number;
  row: Issue;
}

export function mountIssues(container: HTMLElement, app: App): () => void {
  let alive = true;
  let filter: Filter = "open";
  let listStatus: Status = "loading";
  let listError = "";
  let listToken = 0;
  let rows: Issue[] = [];
  let rowError = "";
  let selected: Detail | null = null;
  let view: View | null = null;
  let keySeq = 0;

  const userInput = h("input", {
    testid: "user",
    value: "guest",
    attrs: { type: "text", "aria-label": "Current user" },
    onInput: () => updateAssignLabels(),
  });
  const filterOpen = h("button", { testid: "filter-open", text: "Open", onClick: () => setFilter("open") });
  const filterClosed = h("button", { testid: "filter-closed", text: "Closed", onClick: () => setFilter("closed") });
  const rowErrorEl = h("p", { testid: "row-error", cls: "error" });
  const listEl = h("div", { testid: "list" });
  const detailEl = h("section", { testid: "detail", cls: "detail" }, h("p", { text: "select an issue" }));

  container.append(
    h(
      "div",
      { cls: "toolbar" },
      h("label", {}, "Current user ", userInput),
      h("div", { cls: "filters" }, filterOpen, filterClosed),
    ),
    rowErrorEl,
    listEl,
    detailEl,
  );

  function who(): string {
    return userInput.value;
  }

  function findRow(id: number): Issue | undefined {
    return rows.find((r) => r.id === id);
  }

  // The open list is the full set of open issues, so the count is its length whenever it is shown.
  function syncOpenCount(): void {
    if (alive && filter === "open" && listStatus === "ready") app.setOpenCount(rows.length);
  }

  function setFilter(f: Filter): void {
    if (f === filter) return;
    filter = f;
    loadList();
  }

  function loadList(): void {
    const token = ++listToken;
    const f = filter;
    listStatus = "loading";
    listError = "";
    rows = [];
    renderAll();
    attempt(() => fetchIssues(f)).then(
      (list) => {
        if (!alive || token !== listToken) return;
        listStatus = "ready";
        rows = list;
        syncOpenCount();
        renderAll();
      },
      (e: unknown) => {
        if (!alive || token !== listToken) return;
        listStatus = "error";
        listError = messageOf(e);
        renderAll();
      },
    );
  }

  /** Takes an open row off the list for a close that has started. Returns what to put back if it is declined. */
  function takeOpenRow(id: number): Removed | null {
    if (!alive || filter !== "open" || listStatus !== "ready") return null;
    const index = rows.findIndex((r) => r.id === id);
    if (index < 0) return null;
    const [row] = rows.splice(index, 1);
    syncOpenCount();
    return { index, row };
  }

  function restoreOpenRow(removed: Removed | null): void {
    if (!removed) return;
    if (alive && filter === "open" && listStatus === "ready") {
      if (!rows.some((r) => r.id === removed.row.id)) {
        rows.splice(Math.min(removed.index, rows.length), 0, removed.row);
      }
      syncOpenCount();
    } else {
      // The open list is not on screen, so the count is moved back directly.
      app.adjustOpenCount(1);
    }
  }

  /** Changes only the "assign to ..." labels, in place, so typing never replaces the buttons. */
  function updateAssignLabels(): void {
    if (!alive) return;
    const label = `assign to ${who()}`;
    for (const btn of listEl.querySelectorAll<HTMLButtonElement>('[data-testid="row-assign"]')) {
      btn.textContent = label;
    }
    if (selected !== null && view !== null) view.assignBtn.textContent = label;
  }

  function renderFilters(): void {
    filterOpen.setAttribute("aria-pressed", String(filter === "open"));
    filterClosed.setAttribute("aria-pressed", String(filter === "closed"));
  }

  function renderList(): void {
    if (listStatus === "loading") {
      listEl.replaceChildren(h("p", { text: `loading ${filter} issues` }));
      return;
    }
    if (listStatus === "error") {
      listEl.replaceChildren(
        h("p", { cls: "error", text: `list error: ${listError}` }),
        h("button", { testid: "list-retry", text: "try again", onClick: () => loadList() }),
      );
      return;
    }
    if (rows.length === 0) {
      listEl.replaceChildren(h("p", { text: `no ${filter} issues` }));
      return;
    }
    listEl.replaceChildren(h("ul", { cls: "issues" }, ...rows.map(rowItem)));
  }

  function rowItem(row: Issue): HTMLLIElement {
    const isSelected = selected !== null && selected.id === row.id;
    const issue = h("button", {
      testid: "issue",
      cls: isSelected ? "issue selected" : "issue",
      text: `#${row.id} ${row.title} (${row.assignee ?? "unassigned"})`,
      onClick: () => select(row.id),
    });
    const assignBtn = h("button", {
      testid: "row-assign",
      text: `assign to ${who()}`,
      onClick: () => rowAssign(row.id),
    });
    const kids: HTMLElement[] = [issue, assignBtn];
    if (filter === "open") {
      kids.push(h("button", { testid: "row-close", text: "close", onClick: () => rowClose(row.id) }));
    }
    return h("li", { cls: "issue-row" }, ...kids);
  }

  function renderAll(): void {
    if (!alive) return;
    renderFilters();
    rowErrorEl.textContent = rowError;
    renderList();
    if (selected !== null) renderDetail(selected);
  }

  function select(id: number): void {
    if (selected !== null && selected.id === id) return;
    const d: Detail = {
      id,
      load: "loading",
      loadError: "",
      title: "",
      body: "",
      errors: { assign: "", rename: "", close: "", post: "", label: "" },
      comments: { status: "loading", error: "", items: [] },
      sending: [],
      labels: { status: "loading", error: "", items: [] },
      related: { status: "idle", error: "", hits: [] },
    };
    selected = d;
    view = buildView(d);
    detailEl.replaceChildren(view.root);
    renderList();
    loadDetail(d);
    loadComments(d);
    loadLabels(d);
  }

  function buildView(d: Detail): View {
    const status = h("p", { cls: "status" });
    const heading = h("h2", {});
    const body = h("p", { cls: "body" });

    const assignBtn = h("button", {
      testid: "assign",
      onClick: () => {
        d.errors.assign = "";
        assignIssue(d.id, (m) => {
          d.errors.assign = `assign error: ${m}`;
        });
      },
    });
    const assignError = h("p", { testid: "assign-error", cls: "error" });

    const titleInput = h("input", { testid: "title-input", attrs: { type: "text", "aria-label": "New title" } });
    const renameBtn = h("button", { testid: "rename", text: "rename", onClick: () => renameFrom(d) });
    const renameError = h("p", { testid: "rename-error", cls: "error" });

    const closeBtn = h("button", { testid: "close", text: "close", onClick: () => closeFrom(d) });
    const closeError = h("p", { testid: "close-error", cls: "error" });
    const retry = h("button", { testid: "retry", text: "retry", onClick: () => loadDetail(d) });

    const commentStatus = h("p", { cls: "status" });
    const commentList = h("ul", { cls: "comments" });
    const commentInput = h("input", { testid: "comment-input", attrs: { type: "text", "aria-label": "Comment" } });
    const postBtn = h("button", { testid: "post", text: "post", onClick: () => postComment(d) });
    const postError = h("p", { testid: "post-error", cls: "error" });
    const comments = h(
      "section",
      { testid: "comments", cls: "panel" },
      h("h3", { text: "Comments" }),
      commentStatus,
      commentList,
      h("div", { cls: "row" }, commentInput, postBtn),
      postError,
    );

    const labelStatus = h("p", { cls: "status" });
    const labelList = h("ul", { testid: "label-list", cls: "labels" });
    const labelInput = h("input", { testid: "label-input", attrs: { type: "text", "aria-label": "New label" } });
    const addLabelBtn = h("button", { testid: "add-label", text: "add label", onClick: () => addLabelFrom(d) });
    const labelError = h("p", { testid: "label-error", cls: "error" });
    const labels = h(
      "section",
      { testid: "labels", cls: "panel" },
      h("h3", { text: "Labels" }),
      labelStatus,
      labelList,
      h("div", { cls: "row" }, labelInput, addLabelBtn),
      labelError,
    );

    const related = h("section", { testid: "related", cls: "panel" });

    const root = h(
      "div",
      { cls: "detail-body" },
      status,
      heading,
      body,
      h("div", { cls: "actions" }, assignBtn, assignError, closeBtn, closeError, retry),
      h("div", { cls: "rename" }, titleInput, renameBtn, renameError),
      comments,
      labels,
      related,
    );

    return {
      root,
      status,
      heading,
      body,
      assignBtn,
      assignError,
      titleInput,
      renameError,
      closeError,
      commentStatus,
      commentList,
      commentInput,
      postError,
      labelStatus,
      labelList,
      labelInput,
      labelError,
      related,
    };
  }

  function renderDetail(d: Detail): void {
    if (!alive || selected !== d || view === null) return;
    const v = view;

    v.status.textContent =
      d.load === "loading"
        ? `loading #${d.id}`
        : d.load === "notfound"
          ? `detail error: issue #${d.id} not found`
          : d.load === "error"
            ? `detail error: ${d.loadError}`
            : "";
    v.heading.textContent = d.load === "loaded" ? `#${d.id} ${d.title}` : "";
    v.body.textContent = d.load === "loaded" ? d.body : "";

    v.assignBtn.textContent = `assign to ${who()}`;
    v.assignError.textContent = d.errors.assign;
    v.renameError.textContent = d.errors.rename;
    v.closeError.textContent = d.errors.close;

    v.commentStatus.textContent =
      d.comments.status === "loading"
        ? "loading comments"
        : d.comments.status === "error"
          ? `comments error: ${d.comments.error}`
          : "";
    v.commentList.replaceChildren(
      ...d.comments.items.map((c) => h("li", { testid: "comment", text: `${c.author}: ${c.text}` })),
      ...d.sending.map((s) => h("li", { testid: "comment", text: `${s.author}: ${s.text} (sending…)` })),
    );
    v.postError.textContent = d.errors.post;

    v.labelStatus.textContent =
      d.labels.status === "loading"
        ? "loading labels"
        : d.labels.status === "error"
          ? `labels error: ${d.labels.error}`
          : "";
    v.labelList.replaceChildren(
      ...d.labels.items.map((label) =>
        h(
          "li",
          {},
          h("span", { testid: "label", text: label }),
          h("button", { testid: "remove-label", text: `remove ${label}`, onClick: () => removeLabelFrom(d, label) }),
        ),
      ),
    );
    v.labelError.textContent = d.errors.label;

    const r = d.related;
    const nodes: Node[] = [h("h3", { text: "Related help" })];
    if (r.status === "loading") nodes.push(h("p", { text: "finding related help" }));
    else if (r.status === "error") nodes.push(h("p", { cls: "error", text: `related help failed: ${r.error}` }));
    else if (r.status === "ready" && r.hits.length === 0) nodes.push(h("p", { text: "no related help" }));
    else if (r.status === "ready") {
      for (const hit of r.hits.slice(0, 3)) {
        nodes.push(
          h("button", {
            testid: "related-hit",
            text: hit.name,
            onClick: () => app.openHelp({ query: d.title, hitId: hit.id }),
          }),
        );
      }
    }
    v.related.replaceChildren(...nodes);
  }

  function loadDetail(d: Detail): void {
    d.load = "loading";
    d.loadError = "";
    renderDetail(d);
    attempt(() => fetchIssue(d.id)).then(
      (issue) => {
        if (!alive || selected !== d) return;
        if (issue === null) {
          d.load = "notfound";
        } else {
          d.load = "loaded";
          d.title = issue.title;
          d.body = issue.body;
        }
        renderDetail(d);
        if (issue !== null) loadRelated(d);
      },
      (e: unknown) => {
        if (!alive || selected !== d) return;
        d.load = "error";
        d.loadError = messageOf(e);
        renderDetail(d);
      },
    );
  }

  function loadRelated(d: Detail): void {
    d.related = { status: "loading", error: "", hits: [] };
    renderDetail(d);
    attempt(() => search(d.title)).then(
      (hits) => {
        if (!alive) return;
        d.related = { status: "ready", error: "", hits };
        renderDetail(d);
      },
      (e: unknown) => {
        if (!alive) return;
        d.related = { status: "error", error: messageOf(e), hits: [] };
        renderDetail(d);
      },
    );
  }

  function loadComments(d: Detail): void {
    d.comments.status = "loading";
    d.comments.error = "";
    renderDetail(d);
    attempt(() => fetchComments(d.id)).then(
      (items) => {
        if (!alive) return;
        d.comments.status = "ready";
        d.comments.items = items;
        renderDetail(d);
      },
      (e: unknown) => {
        if (!alive) return;
        d.comments.status = "error";
        d.comments.error = messageOf(e);
        renderDetail(d);
      },
    );
  }

  function loadLabels(d: Detail): void {
    d.labels.status = "loading";
    d.labels.error = "";
    renderDetail(d);
    attempt(() => fetchLabels(d.id)).then(
      (items) => {
        if (!alive) return;
        d.labels.status = "ready";
        d.labels.items = items;
        renderDetail(d);
      },
      (e: unknown) => {
        if (!alive) return;
        d.labels.status = "error";
        d.labels.error = messageOf(e);
        renderDetail(d);
      },
    );
  }

  /** Assigns on the server at once showing the current user; onDecline gets the server's message if it refuses. */
  function assignIssue(id: number, onDecline: (message: string) => void): void {
    const user = who();
    const row = findRow(id);
    const before = row ? row.assignee : null;
    if (row) row.assignee = user;
    renderAll();
    attempt(() => assign(id, user)).then(
      () => undefined,
      (e: unknown) => {
        const r = findRow(id);
        if (r && r.assignee === user) r.assignee = before;
        if (!alive) return;
        onDecline(messageOf(e));
        renderAll();
      },
    );
  }

  function rowAssign(id: number): void {
    rowError = "";
    assignIssue(id, (m) => {
      rowError = `row error: ${m}`;
    });
  }

  function renameFrom(d: Detail): void {
    const v = view;
    if (v === null || selected !== d) return;
    const title = v.titleInput.value.trim();
    if (title === "") return;
    const id = d.id;
    const rowBefore = findRow(id)?.title;
    const detailBefore = d.title;
    const wasLoaded = d.load === "loaded";
    d.errors.rename = "";
    const row = findRow(id);
    if (row) row.title = title;
    if (wasLoaded) d.title = title;
    renderAll();
    attempt(() => renameIssue(id, title)).then(
      () => undefined,
      (e: unknown) => {
        const r = findRow(id);
        if (r && r.title === title && rowBefore !== undefined) r.title = rowBefore;
        if (wasLoaded && d.title === title) d.title = detailBefore;
        if (!alive) return;
        d.errors.rename = `rename error: ${messageOf(e)}`;
        renderAll();
      },
    );
  }

  function closeFrom(d: Detail): void {
    d.errors.close = "";
    const removed = takeOpenRow(d.id);
    renderAll();
    attempt(() => closeIssue(d.id)).then(
      () => undefined,
      (e: unknown) => {
        restoreOpenRow(removed);
        if (!alive) return;
        d.errors.close = `close error: ${messageOf(e)}`;
        renderAll();
      },
    );
  }

  function rowClose(id: number): void {
    rowError = "";
    const removed = takeOpenRow(id);
    renderAll();
    attempt(() => closeIssue(id)).then(
      () => undefined,
      (e: unknown) => {
        restoreOpenRow(removed);
        if (!alive) return;
        rowError = `row error: ${messageOf(e)}`;
        renderAll();
      },
    );
  }

  function postComment(d: Detail): void {
    const v = view;
    if (v === null || selected !== d) return;
    const text = v.commentInput.value.trim();
    if (text === "") return;
    const author = who();
    const key = ++keySeq;
    d.errors.post = "";
    d.sending.push({ key, author, text });
    v.commentInput.value = "";
    renderDetail(d);
    attempt(() => addComment(d.id, author, text)).then(
      (comment) => {
        d.sending = d.sending.filter((s) => s.key !== key);
        d.comments.items.push(comment);
        renderDetail(d);
      },
      (e: unknown) => {
        d.sending = d.sending.filter((s) => s.key !== key);
        if (!alive) return;
        d.errors.post = `post error: ${messageOf(e)}`;
        renderDetail(d);
      },
    );
  }

  function addLabelFrom(d: Detail): void {
    const v = view;
    if (v === null || selected !== d) return;
    const label = v.labelInput.value.trim();
    if (label === "" || d.labels.items.includes(label)) return;
    d.errors.label = "";
    d.labels.items.push(label);
    v.labelInput.value = "";
    renderDetail(d);
    attempt(() => addLabel(d.id, label)).then(
      () => undefined,
      (e: unknown) => {
        const i = d.labels.items.lastIndexOf(label);
        if (i >= 0) d.labels.items.splice(i, 1);
        if (!alive) return;
        d.errors.label = `label error: ${messageOf(e)}`;
        renderDetail(d);
      },
    );
  }

  function removeLabelFrom(d: Detail, label: string): void {
    const i = d.labels.items.indexOf(label);
    if (i < 0) return;
    d.errors.label = "";
    d.labels.items.splice(i, 1);
    renderDetail(d);
    attempt(() => removeLabel(d.id, label)).then(
      () => undefined,
      (e: unknown) => {
        if (!d.labels.items.includes(label)) {
          d.labels.items.splice(Math.min(i, d.labels.items.length), 0, label);
        }
        if (!alive) return;
        d.errors.label = `label error: ${messageOf(e)}`;
        renderDetail(d);
      },
    );
  }

  loadList();

  return () => {
    alive = false;
  };
}
