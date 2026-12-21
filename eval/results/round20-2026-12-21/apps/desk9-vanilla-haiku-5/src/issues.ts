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
import { attempt, btn, errMsg, h, input } from "./dom.js";
import type { Instance, Shell } from "./shell.js";

type Filter = "open" | "closed";
interface Row {
  id: number;
  title: string;
  assignee: string | null;
}
interface Hit {
  id: number;
  name: string;
}
interface Post {
  author: string;
  text: string;
  pending: boolean;
}
type Load<T> = { s: "loading" } | { s: "err"; msg: string } | { s: "ok"; v: T };
type ListState = { s: "loading" } | { s: "err"; msg: string } | { s: "ok"; rows: Row[] };
interface Detail extends Instance {
  refreshUser(): void;
}

export function startIssues(shell: Shell): Instance {
  let alive = true;
  let user = "guest";
  let filter: Filter = "open";
  let listSeq = 0;
  let list: ListState = { s: "loading" };
  let rowError = "";
  let detail: Detail | null = null;

  const listEl = h("div", { testid: "list" });
  const rowErrorEl = h("p", { testid: "row-error" });
  const detailEl = h("div", { testid: "detail" }, "select an issue");
  const filterOpen = btn("Open", "filter-open", () => setFilter("open"));
  const filterClosed = btn("Closed", "filter-closed", () => setFilter("closed"));
  const userInput = input("user", "Current user", user, v => {
    user = v;
    refreshUser();
  });

  const el = h(
    "section",
    { testid: "issues-page" },
    h("p", {}, "Current user ", userInput),
    h("div", {}, filterOpen, filterClosed),
    rowErrorEl,
    listEl,
    detailEl,
  );

  // ---- the list -------------------------------------------------------

  function rowText(r: Row): string {
    return `#${r.id} ${r.title} (${r.assignee ?? "unassigned"})`;
  }

  function findRow(id: number): Row | undefined {
    return list.s === "ok" ? list.rows.find(r => r.id === id) : undefined;
  }

  function renderRowError(): void {
    rowErrorEl.textContent = rowError;
  }

  function renderList(): void {
    if (list.s === "loading") {
      listEl.textContent = `loading ${filter} issues`;
      return;
    }
    if (list.s === "err") {
      listEl.textContent = `list error: ${list.msg}`;
      return;
    }
    const ul = h("ul");
    for (const r of list.rows) {
      const id = r.id;
      ul.append(
        h(
          "li",
          {},
          btn(rowText(r), "issue", () => select(id)),
          btn(`assign to ${user}`, "row-assign", () => rowAssign(id)),
          ...(filter === "open" ? [btn("close", "row-close", () => rowClose(id))] : []),
        ),
      );
    }
    listEl.replaceChildren(ul);
  }

  function syncFilter(): void {
    filterOpen.setAttribute("aria-pressed", String(filter === "open"));
    filterClosed.setAttribute("aria-pressed", String(filter === "closed"));
  }

  function setFilter(f: Filter): void {
    if (f === filter) return;
    filter = f;
    syncFilter();
    loadList();
  }

  function loadList(): void {
    const seq = ++listSeq;
    const f = filter;
    list = { s: "loading" };
    renderList();
    attempt(() => fetchIssues(f)).then(
      rows => {
        if (!alive || seq !== listSeq) return;
        list = { s: "ok", rows: rows.map(r => ({ id: r.id, title: r.title, assignee: r.assignee })) };
        if (f === "open") shell.count.set(rows.length);
        renderList();
      },
      e => {
        if (!alive || seq !== listSeq) return;
        list = { s: "err", msg: errMsg(e) };
        renderList();
      },
    );
  }

  function setRowTitle(id: number, title: string): void {
    const r = findRow(id);
    if (r) {
      r.title = title;
      renderList();
    }
  }

  /** Assigns on the server, showing the new assignee at once. onError runs only if the page is still open. */
  function assignIssue(id: number, who: string, onError: (msg: string) => void): void {
    if (who.trim() === "") return;
    const row = findRow(id);
    const before = row ? row.assignee : null;
    if (row) row.assignee = who;
    renderList();
    attempt(() => assign(id, who)).then(
      () => {},
      e => {
        if (!alive) return;
        const r = findRow(id);
        if (r && r.assignee === who) r.assignee = before;
        renderList();
        onError(errMsg(e));
      },
    );
  }

  /**
   * Closes on the server, taking the row out of the open list at once and the count with it.
   * A decline puts both back where they were, unless the open list has been reloaded meanwhile.
   */
  function closeFlow(id: number, onError: (msg: string) => void): void {
    const seq = listSeq;
    const gen = shell.count.gen;
    let removed: { row: Row; index: number } | null = null;
    if (list.s === "ok" && filter === "open") {
      const index = list.rows.findIndex(r => r.id === id);
      if (index >= 0) {
        removed = { row: list.rows[index], index };
        list.rows.splice(index, 1);
        shell.count.adjust(-1);
      }
    }
    renderList();
    attempt(() => closeIssue(id)).then(
      () => {},
      e => {
        if (removed) {
          if (shell.count.gen === gen) shell.count.adjust(1);
          if (alive && seq === listSeq && list.s === "ok") {
            const at = Math.min(removed.index, list.rows.length);
            list.rows.splice(at, 0, removed.row);
            renderList();
          }
        }
        if (alive) onError(errMsg(e));
      },
    );
  }

  function rowAssign(id: number): void {
    rowError = "";
    renderRowError();
    assignIssue(id, user, msg => {
      rowError = `row error: ${msg}`;
      renderRowError();
    });
  }

  function rowClose(id: number): void {
    rowError = "";
    renderRowError();
    closeFlow(id, msg => {
      rowError = `row error: ${msg}`;
      renderRowError();
    });
  }

  function refreshUser(): void {
    renderList();
    detail?.refreshUser();
  }

  function select(id: number): void {
    detail?.dispose();
    detail = startDetail(id);
    detailEl.replaceChildren(detail.el);
  }

  // ---- the detail of one selected issue --------------------------------

  function startDetail(id: number): Detail {
    let live = true;
    let status: "loading" | "ok" | "notfound" | "error" = "loading";
    let statusMsg = `loading #${id}`;
    let title = "";
    let body = "";
    let related: Load<Hit[]> = { s: "loading" };
    let comments: Load<Post[]> = { s: "loading" };
    let labels: Load<string[]> = { s: "loading" };
    let assignErr = "";
    let renameErr = "";
    let closeErr = "";
    let postErr = "";
    let labelErr = "";
    let detailSeq = 0;
    let relatedSeq = 0;

    const statusEl = h("p", { testid: "detail-status" });
    const retry = btn("retry", "retry", () => loadDetail());
    const heading = h("h2");
    const bodyEl = h("p");

    const assignBtn = btn("", "assign", () => onAssign());
    const titleInput = input("title-input", "New title", "");
    const renameBtn = btn("rename", "rename", () => onRename());
    const closeBtn = btn("close", "close", () => onClose());
    const actions = h("div", {}, assignBtn, titleInput, renameBtn, closeBtn);
    const assignErrEl = h("p");
    const renameErrEl = h("p");
    const closeErrEl = h("p");
    const errorsEl = h("div", {}, assignErrEl, renameErrEl, closeErrEl);

    const relatedStatus = h("p");
    const relatedHits = h("div");
    const relatedEl = h("div", { testid: "related" }, relatedStatus, relatedHits);

    const commentsStatus = h("p");
    const commentsList = h("ul");
    const postErrEl = h("p");
    const commentInput = input("comment-input", "Comment", "");
    const postBtn = btn("post", "post", () => onPost());
    const commentsEl = h(
      "div",
      { testid: "comments" },
      commentsStatus,
      commentsList,
      postErrEl,
      h("div", {}, commentInput, postBtn),
    );

    const labelsStatus = h("p");
    const labelsList = h("ul");
    const labelErrEl = h("p");
    const labelInput = input("label-input", "Label", "");
    const addLabelBtn = btn("add label", "add-label", () => onAddLabel());
    const labelsEl = h(
      "div",
      { testid: "labels" },
      labelsStatus,
      labelsList,
      labelErrEl,
      h("div", {}, labelInput, addLabelBtn),
    );

    const root = h("div", {});

    function paintRelated(): void {
      relatedHits.replaceChildren();
      if (related.s === "loading") {
        relatedStatus.textContent = "finding related help";
      } else if (related.s === "err") {
        relatedStatus.textContent = `related help failed: ${related.msg}`;
      } else if (related.v.length === 0) {
        relatedStatus.textContent = "no related help";
      } else {
        relatedStatus.textContent = "";
        relatedHits.replaceChildren(
          ...related.v
            .slice(0, 3)
            .map(hit =>
              btn(hit.name, "related-hit", () =>
                shell.openHelp({ query: title, hit: { id: hit.id, name: hit.name } }),
              ),
            ),
        );
      }
    }

    function paintComments(): void {
      if (comments.s === "loading") {
        commentsStatus.textContent = "loading comments";
        commentsList.replaceChildren();
      } else if (comments.s === "err") {
        commentsStatus.textContent = `comments error: ${comments.msg}`;
        commentsList.replaceChildren();
      } else {
        commentsStatus.textContent = "";
        commentsList.replaceChildren(
          ...comments.v.map(p =>
            h("li", { testid: "comment" }, `${p.author}: ${p.text}${p.pending ? " (sending…)" : ""}`),
          ),
        );
      }
    }

    function paintLabels(): void {
      if (labels.s === "loading") {
        labelsStatus.textContent = "loading labels";
        labelsList.replaceChildren();
      } else if (labels.s === "err") {
        labelsStatus.textContent = `labels error: ${labels.msg}`;
        labelsList.replaceChildren();
      } else {
        labelsStatus.textContent = "";
        labelsList.replaceChildren(
          ...labels.v.map(name =>
            h(
              "li",
              {},
              h("span", { testid: "label" }, name),
              btn(`remove ${name}`, "remove-label", () => onRemoveLabel(name)),
            ),
          ),
        );
      }
    }

    function paint(): void {
      statusEl.textContent = status === "ok" ? "" : statusMsg;
      heading.textContent = `#${id} ${title}`;
      bodyEl.textContent = body;
      assignBtn.textContent = `assign to ${user}`;
      assignErrEl.textContent = assignErr;
      renameErrEl.textContent = renameErr;
      closeErrEl.textContent = closeErr;
      postErrEl.textContent = postErr;
      labelErrEl.textContent = labelErr;
      paintRelated();
      paintComments();
      paintLabels();
      const parts: Node[] = [statusEl, retry];
      if (status === "ok") parts.push(heading, bodyEl);
      parts.push(actions, errorsEl);
      if (status === "ok") parts.push(relatedEl);
      parts.push(commentsEl, labelsEl);
      root.replaceChildren(...parts);
    }

    function loadDetail(): void {
      const seq = ++detailSeq;
      status = "loading";
      statusMsg = `loading #${id}`;
      paint();
      attempt(() => fetchIssue(id)).then(
        issue => {
          if (!live || seq !== detailSeq) return;
          if (issue === null) {
            status = "notfound";
            statusMsg = `detail error: issue #${id} not found`;
            paint();
            return;
          }
          status = "ok";
          title = issue.title;
          body = issue.body;
          paint();
          loadRelated(issue.title);
        },
        e => {
          if (!live || seq !== detailSeq) return;
          status = "error";
          statusMsg = `detail error: ${errMsg(e)}`;
          paint();
        },
      );
    }

    function loadRelated(query: string): void {
      const seq = ++relatedSeq;
      related = { s: "loading" };
      paint();
      attempt(() => search(query)).then(
        hits => {
          if (!live || seq !== relatedSeq) return;
          related = { s: "ok", v: hits };
          paint();
        },
        e => {
          if (!live || seq !== relatedSeq) return;
          related = { s: "err", msg: errMsg(e) };
          paint();
        },
      );
    }

    function loadComments(): void {
      attempt(() => fetchComments(id)).then(
        items => {
          if (!live) return;
          comments = { s: "ok", v: items.map(c => ({ author: c.author, text: c.text, pending: false })) };
          paint();
        },
        e => {
          if (!live) return;
          comments = { s: "err", msg: errMsg(e) };
          paint();
        },
      );
    }

    function loadLabels(): void {
      attempt(() => fetchLabels(id)).then(
        names => {
          if (!live) return;
          labels = { s: "ok", v: names.slice() };
          paint();
        },
        e => {
          if (!live) return;
          labels = { s: "err", msg: errMsg(e) };
          paint();
        },
      );
    }

    function onAssign(): void {
      assignErr = "";
      paint();
      assignIssue(id, user, msg => {
        if (!live) return;
        assignErr = `assign error: ${msg}`;
        paint();
      });
    }

    function onRename(): void {
      const next = titleInput.value.trim();
      if (status !== "ok" || next === "") return;
      const prev = title;
      const rowPrev = findRow(id)?.title;
      renameErr = "";
      title = next;
      setRowTitle(id, next);
      paint();
      attempt(() => renameIssue(id, next)).then(
        () => {},
        e => {
          if (!alive) return;
          const r = findRow(id);
          if (r && r.title === next && rowPrev !== undefined) r.title = rowPrev;
          renderList();
          if (!live) return;
          title = prev;
          renameErr = `rename error: ${errMsg(e)}`;
          paint();
        },
      );
    }

    function onClose(): void {
      closeErr = "";
      paint();
      closeFlow(id, msg => {
        if (!live) return;
        closeErr = `close error: ${msg}`;
        paint();
      });
    }

    function onPost(): void {
      const text = commentInput.value.trim();
      if (text === "" || user.trim() === "" || comments.s !== "ok") return;
      const who = user;
      const posts = comments.v;
      const post: Post = { author: who, text, pending: true };
      postErr = "";
      posts.push(post);
      commentInput.value = "";
      paint();
      attempt(() => addComment(id, who, text)).then(
        () => {
          if (!live) return;
          post.pending = false;
          paint();
        },
        e => {
          if (!live) return;
          const at = posts.indexOf(post);
          if (at >= 0) posts.splice(at, 1);
          postErr = `post error: ${errMsg(e)}`;
          paint();
        },
      );
    }

    function onAddLabel(): void {
      const label = labelInput.value.trim();
      if (label === "" || labels.s !== "ok" || labels.v.includes(label)) return;
      const names = labels.v;
      labelInput.value = "";
      labelErr = "";
      names.push(label);
      paint();
      attempt(() => addLabel(id, label)).then(
        () => {},
        e => {
          if (!live) return;
          const at = names.lastIndexOf(label);
          if (at >= 0) names.splice(at, 1);
          labelErr = `label error: ${errMsg(e)}`;
          paint();
        },
      );
    }

    function onRemoveLabel(label: string): void {
      if (labels.s !== "ok") return;
      const names = labels.v;
      const at = names.indexOf(label);
      if (at < 0) return;
      names.splice(at, 1);
      labelErr = "";
      paint();
      attempt(() => removeLabel(id, label)).then(
        () => {},
        e => {
          if (!live) return;
          names.splice(Math.min(at, names.length), 0, label);
          labelErr = `label error: ${errMsg(e)}`;
          paint();
        },
      );
    }

    loadDetail();
    loadComments();
    loadLabels();

    return {
      el: root,
      dispose(): void {
        live = false;
      },
      refreshUser(): void {
        assignBtn.textContent = `assign to ${user}`;
      },
    };
  }

  // ---- start ------------------------------------------------------------

  syncFilter();
  loadList();

  return {
    el,
    dispose(): void {
      alive = false;
      detail?.dispose();
      detail = null;
    },
  };
}
