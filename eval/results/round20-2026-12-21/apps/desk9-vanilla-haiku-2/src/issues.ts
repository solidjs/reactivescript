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
import type { Hit, Issue } from "./api.js";
import { h } from "./dom";
import type { Kid } from "./dom";
import { attempt, messageOf } from "./errors";
import type { Shell } from "./shell";

type Filter = "open" | "closed";
type LoadState = "loading" | "ready" | "error";

interface CommentRow {
  author: string;
  text: string;
  pending: boolean;
}

/** The elements of the detail that get updated in place. */
interface View {
  heading: HTMLElement;
  body: HTMLElement;
  assign: HTMLButtonElement;
  errs: HTMLElement;
  related: HTMLElement;
  commentsStatus: HTMLElement;
  commentsList: HTMLElement;
  postErr: HTMLElement;
  labelsStatus: HTMLElement;
  labelsList: HTMLElement;
  labelErr: HTMLElement;
}

/** One selection of an issue. A new selection makes a new object, so late answers can be recognised. */
interface Sel {
  id: number;
  status: "loading" | "ready" | "notfound" | "error";
  title: string;
  body: string;
  error: string;
  assignErr: string | null;
  renameErr: string | null;
  closeErr: string | null;
  comments: { status: LoadState; list: CommentRow[]; error: string; postErr: string | null };
  labels: { status: LoadState; list: string[]; error: string; actionErr: string | null };
  related: { status: "idle" | "searching" | "ready" | "failed"; query: string; hits: Hit[]; error: string };
  view: View | null;
}

/** The issues page. Returns the function that discards it. */
export function mountIssues(host: HTMLElement, shell: Shell): () => void {
  let alive = true;
  let user = "guest";
  let filter: Filter = "open";
  let listGen = 0;
  let listState: LoadState = "loading";
  let listError = "";
  let rows: Issue[] = [];
  const hidden = new Set<number>(); // rows of the open list that are closing (or closed)
  const closing = new Set<number>(); // issues with a close request in the air
  let rowError: string | null = null;
  let sel: Sel | null = null;

  const detailEl = h("div", { testid: "detail" }, "select an issue");
  const listEl = h("div", { testid: "list" });
  const rowErrEl = h("p", { testid: "row-error" });
  const openBtn = h("button", { testid: "filter-open", onClick: () => setFilter("open") }, "Open");
  const closedBtn = h("button", { testid: "filter-closed", onClick: () => setFilter("closed") }, "Closed");
  const userInput = h("input", {
    testid: "user",
    value: user,
    onInput: (v) => {
      user = v;
      renderUser();
    },
  });

  host.replaceChildren(
    h("div", {}, h("label", {}, "Current user ", userInput)),
    h("div", {}, openBtn, closedBtn),
    h("div", {}, listEl, rowErrEl),
    detailEl,
  );

  // ---- list ----

  function renderFilter(): void {
    openBtn.setAttribute("aria-pressed", String(filter === "open"));
    closedBtn.setAttribute("aria-pressed", String(filter === "closed"));
  }

  function renderUser(): void {
    renderList();
    if (sel) renderDetail(sel);
  }

  function renderList(): void {
    if (!alive) return;
    rowErrEl.textContent = rowError === null ? "" : `row error: ${rowError}`;
    if (listState === "loading") {
      listEl.replaceChildren(`loading ${filter} issues`);
      return;
    }
    if (listState === "error") {
      listEl.replaceChildren(`list error: ${listError}`);
      return;
    }
    listEl.replaceChildren(h("ul", {}, ...rows.filter((r) => !hidden.has(r.id)).map(rowEl)));
  }

  function rowEl(r: Issue): HTMLElement {
    const kids: Kid[] = [
      h("button", { testid: "issue", onClick: () => select(r.id) }, `#${r.id} ${r.title} (${r.assignee ?? "unassigned"})`),
      h("button", { testid: "row-assign", onClick: () => rowAssign(r.id) }, `assign to ${user}`),
    ];
    if (filter === "open") kids.push(h("button", { testid: "row-close", onClick: () => rowClose(r.id) }, "close"));
    return h("li", {}, ...kids);
  }

  function loadList(): void {
    const gen = ++listGen;
    const f = filter;
    listState = "loading";
    listError = "";
    rows = [];
    hidden.clear();
    renderList();
    attempt(() => fetchIssues(f)).then(
      (xs) => {
        if (!alive || gen !== listGen) return;
        rows = xs;
        listState = "ready";
        if (f === "open") shell.setOpenCount(xs.length);
        renderList();
      },
      (e: unknown) => {
        if (!alive || gen !== listGen) return;
        listState = "error";
        listError = messageOf(e);
        renderList();
      },
    );
  }

  function setFilter(f: Filter): void {
    if (f === filter) return;
    filter = f;
    renderFilter();
    loadList();
  }

  // ---- assign and close, shared by the rows and the detail ----

  function startAssign(id: number, onError: (msg: string) => void): void {
    const u = user;
    const gen = listGen;
    const row = rows.find((r) => r.id === id);
    const before = row ? row.assignee : null;
    if (row) {
      row.assignee = u;
      renderList();
    }
    attempt(() => assign(id, u)).then(
      (res) => {
        if (gen !== listGen) return;
        const r = rows.find((x) => x.id === id);
        if (r) {
          r.assignee = res.assignee;
          renderList();
        }
      },
      (e: unknown) => {
        if (gen === listGen) {
          const r = rows.find((x) => x.id === id);
          if (r) {
            r.assignee = before;
            renderList();
          }
        }
        onError(messageOf(e));
      },
    );
  }

  function startClose(id: number, onError: (msg: string) => void): void {
    if (closing.has(id)) return; // already on its way: a second click sends nothing
    closing.add(id);
    const gen = listGen;
    const counted = filter === "open" && listState === "ready" && !hidden.has(id) && rows.some((r) => r.id === id);
    if (counted) {
      hidden.add(id);
      shell.adjustOpenCount(-1);
      renderList();
    }
    attempt(() => closeIssue(id)).then(
      () => {
        closing.delete(id);
      },
      (e: unknown) => {
        closing.delete(id);
        if (counted && gen === listGen) {
          hidden.delete(id);
          shell.adjustOpenCount(1);
          renderList();
        }
        onError(messageOf(e));
      },
    );
  }

  // ---- row actions ----

  function rowAssign(id: number): void {
    rowError = null;
    renderList();
    startAssign(id, (msg) => {
      rowError = msg;
      renderList();
    });
  }

  function rowClose(id: number): void {
    rowError = null;
    renderList();
    startClose(id, (msg) => {
      rowError = msg;
      renderList();
    });
  }

  // ---- selection and detail ----

  function select(id: number): void {
    const s: Sel = {
      id,
      status: "loading",
      title: "",
      body: "",
      error: "",
      assignErr: null,
      renameErr: null,
      closeErr: null,
      comments: { status: "loading", list: [], error: "", postErr: null },
      labels: { status: "loading", list: [], error: "", actionErr: null },
      related: { status: "idle", query: "", hits: [], error: "" },
      view: null,
    };
    sel = s;
    s.view = buildDetail(s);
    loadDetail(s);
    loadComments(s);
    loadLabels(s);
  }

  function buildDetail(s: Sel): View {
    const heading = h("p", {});
    const body = h("p", {});
    const retryBtn = h("button", { testid: "retry", onClick: () => loadDetail(s) }, "retry");
    const assignBtn = h("button", { testid: "assign", onClick: () => assignDetail(s) });
    const titleInput = h("input", { testid: "title-input", placeholder: "New title" });
    const renameBtn = h("button", { testid: "rename", onClick: () => renameDetail(s, titleInput) }, "rename");
    const closeBtn = h("button", { testid: "close", onClick: () => closeDetail(s) }, "close");
    const errs = h("div", {});
    const related = h("div", { testid: "related" });

    const commentsStatus = h("p", {});
    const commentsList = h("ul", {});
    const commentInput = h("input", { testid: "comment-input", placeholder: "Add a comment" });
    const postBtn = h("button", { testid: "post", onClick: () => postComment(s, commentInput) }, "post");
    const postErr = h("p", {});
    const commentsBox = h(
      "section",
      { testid: "comments" },
      commentsStatus,
      commentsList,
      h("div", {}, commentInput, postBtn),
      postErr,
    );

    const labelsStatus = h("p", {});
    const labelsList = h("ul", {});
    const labelInput = h("input", { testid: "label-input", placeholder: "Add a label" });
    const addBtn = h("button", { testid: "add-label", onClick: () => addLabelClick(s, labelInput) }, "add label");
    const labelErr = h("p", {});
    const labelsBox = h(
      "section",
      { testid: "labels" },
      labelsStatus,
      labelsList,
      h("div", {}, labelInput, addBtn),
      labelErr,
    );

    detailEl.replaceChildren(
      heading,
      body,
      h("div", {}, retryBtn, assignBtn, titleInput, renameBtn, closeBtn),
      errs,
      related,
      commentsBox,
      labelsBox,
    );
    return {
      heading,
      body,
      assign: assignBtn,
      errs,
      related,
      commentsStatus,
      commentsList,
      postErr,
      labelsStatus,
      labelsList,
      labelErr,
    };
  }

  function renderDetail(s: Sel): void {
    const v = s.view;
    if (!alive || sel !== s || v === null) return;

    v.heading.textContent =
      s.status === "loading"
        ? `loading #${s.id}`
        : s.status === "ready"
          ? `#${s.id} ${s.title}`
          : s.status === "notfound"
            ? `detail error: issue #${s.id} not found`
            : `detail error: ${s.error}`;
    v.body.textContent = s.status === "ready" ? s.body : "";
    v.assign.textContent = `assign to ${user}`;

    const errs: string[] = [];
    if (s.assignErr !== null) errs.push(`assign error: ${s.assignErr}`);
    if (s.renameErr !== null) errs.push(`rename error: ${s.renameErr}`);
    if (s.closeErr !== null) errs.push(`close error: ${s.closeErr}`);
    v.errs.replaceChildren(...errs.map((t) => h("p", {}, t)));

    const r = s.related;
    if (s.status !== "ready" || r.status === "idle") {
      v.related.replaceChildren();
    } else if (r.status === "searching") {
      v.related.replaceChildren("finding related help");
    } else if (r.status === "failed") {
      v.related.replaceChildren(`related help failed: ${r.error}`);
    } else if (r.hits.length === 0) {
      v.related.replaceChildren("no related help");
    } else {
      v.related.replaceChildren(
        ...r.hits
          .slice(0, 3)
          .map((hit) => h("button", { testid: "related-hit", onClick: () => openHit(r.query, hit) }, hit.name)),
      );
    }

    const c = s.comments;
    v.commentsStatus.textContent =
      c.status === "loading" ? "loading comments" : c.status === "error" ? `comments error: ${c.error}` : "";
    v.commentsList.replaceChildren(
      ...c.list.map((row) =>
        h("li", { testid: "comment" }, `${row.author}: ${row.text}${row.pending ? " (sending…)" : ""}`),
      ),
    );
    v.postErr.textContent = c.postErr === null ? "" : `post error: ${c.postErr}`;

    const l = s.labels;
    v.labelsStatus.textContent =
      l.status === "loading" ? "loading labels" : l.status === "error" ? `labels error: ${l.error}` : "";
    v.labelsList.replaceChildren(
      ...(l.status === "ready" ? l.list : []).map((label) =>
        h(
          "li",
          {},
          h("span", { testid: "label" }, label),
          h("button", { testid: "remove-label", onClick: () => removeLabelClick(s, label) }, `remove ${label}`),
        ),
      ),
    );
    v.labelErr.textContent = l.actionErr === null ? "" : `label error: ${l.actionErr}`;
  }

  function loadDetail(s: Sel): void {
    s.status = "loading";
    s.error = "";
    renderDetail(s);
    attempt(() => fetchIssue(s.id)).then(
      (d) => {
        if (!alive || sel !== s) return;
        if (d === null) {
          s.status = "notfound";
          renderDetail(s);
          return;
        }
        s.status = "ready";
        s.title = d.title;
        s.body = d.body;
        renderDetail(s);
        loadRelated(s);
      },
      (e: unknown) => {
        if (!alive || sel !== s) return;
        s.status = "error";
        s.error = messageOf(e);
        renderDetail(s);
      },
    );
  }

  function loadRelated(s: Sel): void {
    const q = s.title;
    s.related = { status: "searching", query: q, hits: [], error: "" };
    renderDetail(s);
    attempt(() => search(q)).then(
      (hits) => {
        if (!alive || sel !== s) return;
        s.related = { status: "ready", query: q, hits, error: "" };
        renderDetail(s);
      },
      (e: unknown) => {
        if (!alive || sel !== s) return;
        s.related = { status: "failed", query: q, hits: [], error: messageOf(e) };
        renderDetail(s);
      },
    );
  }

  function openHit(query: string, hit: Hit): void {
    shell.go("help", { query, hit: { id: hit.id, name: hit.name } });
  }

  function assignDetail(s: Sel): void {
    s.assignErr = null;
    renderDetail(s);
    startAssign(s.id, (msg) => {
      if (sel !== s) return;
      s.assignErr = msg;
      renderDetail(s);
    });
  }

  function closeDetail(s: Sel): void {
    s.closeErr = null;
    renderDetail(s);
    startClose(s.id, (msg) => {
      if (sel !== s) return;
      s.closeErr = msg;
      renderDetail(s);
    });
  }

  function renameDetail(s: Sel, input: HTMLInputElement): void {
    const title = input.value.trim();
    if (title === "" || s.status !== "ready") return;
    const id = s.id;
    const gen = listGen;
    const prevDetail = s.title;
    const row = rows.find((r) => r.id === id);
    const prevRow = row ? row.title : null;
    s.renameErr = null;
    s.title = title;
    if (row) row.title = title;
    renderDetail(s);
    renderList();
    attempt(() => renameIssue(id, title)).then(
      (res) => {
        if (gen === listGen) {
          const r = rows.find((x) => x.id === id);
          if (r) {
            r.title = res.title;
            renderList();
          }
        }
        if (sel === s) {
          s.title = res.title;
          renderDetail(s);
        }
      },
      (e: unknown) => {
        if (gen === listGen && prevRow !== null) {
          const r = rows.find((x) => x.id === id);
          if (r) {
            r.title = prevRow;
            renderList();
          }
        }
        if (sel === s) {
          s.title = prevDetail;
          s.renameErr = messageOf(e);
          renderDetail(s);
        }
      },
    );
  }

  // ---- comments ----

  function loadComments(s: Sel): void {
    attempt(() => fetchComments(s.id)).then(
      (xs) => {
        if (!alive || sel !== s) return;
        s.comments.status = "ready";
        s.comments.list = xs.map((c) => ({ author: c.author, text: c.text, pending: false }));
        renderDetail(s);
      },
      (e: unknown) => {
        if (!alive || sel !== s) return;
        s.comments.status = "error";
        s.comments.error = messageOf(e);
        renderDetail(s);
      },
    );
  }

  function postComment(s: Sel, input: HTMLInputElement): void {
    const text = input.value.trim();
    const c = s.comments;
    if (text === "" || c.status === "loading") return;
    const author = user;
    const id = s.id;
    const row: CommentRow = { author, text, pending: true };
    c.postErr = null;
    c.list.push(row);
    input.value = "";
    renderDetail(s);
    attempt(() => addComment(id, author, text)).then(
      () => {
        row.pending = false;
        if (alive && sel === s) renderDetail(s);
      },
      (e: unknown) => {
        c.list = c.list.filter((r) => r !== row);
        c.postErr = messageOf(e);
        if (alive && sel === s) renderDetail(s);
      },
    );
  }

  // ---- labels ----

  function loadLabels(s: Sel): void {
    attempt(() => fetchLabels(s.id)).then(
      (xs) => {
        if (!alive || sel !== s) return;
        s.labels.status = "ready";
        s.labels.list = [...xs];
        renderDetail(s);
      },
      (e: unknown) => {
        if (!alive || sel !== s) return;
        s.labels.status = "error";
        s.labels.error = messageOf(e);
        renderDetail(s);
      },
    );
  }

  function addLabelClick(s: Sel, input: HTMLInputElement): void {
    const label = input.value.trim();
    const l = s.labels;
    if (label === "" || l.status !== "ready" || l.list.includes(label)) return;
    const id = s.id;
    l.actionErr = null;
    l.list.push(label);
    input.value = "";
    renderDetail(s);
    attempt(() => addLabel(id, label)).then(
      () => undefined,
      (e: unknown) => {
        l.list = l.list.filter((x) => x !== label);
        l.actionErr = messageOf(e);
        if (alive && sel === s) renderDetail(s);
      },
    );
  }

  function removeLabelClick(s: Sel, label: string): void {
    const l = s.labels;
    const idx = l.list.indexOf(label);
    if (l.status !== "ready" || idx < 0) return;
    const id = s.id;
    l.actionErr = null;
    l.list.splice(idx, 1);
    renderDetail(s);
    attempt(() => removeLabel(id, label)).then(
      () => undefined,
      (e: unknown) => {
        l.list.splice(Math.min(idx, l.list.length), 0, label);
        l.actionErr = messageOf(e);
        if (alive && sel === s) renderDetail(s);
      },
    );
  }

  renderFilter();
  loadList();

  return () => {
    alive = false;
  };
}
