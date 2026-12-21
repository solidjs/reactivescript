import * as api from "./api.js";
import type { Comment, Hit, Issue, IssueDetail } from "./api.js";
import { el, errMsg, setChildren, setText } from "./dom.js";
import * as store from "./store.js";

export type OpenHelp = (query: string, hits: Hit[], selectedId: number) => void;

type Filter = "open" | "closed";
type ListState = { status: "loading" } | { status: "error"; msg: string } | { status: "loaded" };
type DetailState =
  | { status: "loading" }
  | { status: "error"; msg: string }
  | { status: "notfound" }
  | { status: "loaded"; d: IssueDetail };
type Pending = { key: number; author: string; text: string };
type LabelOp = { seq: number; kind: "add" | "remove"; label: string };

interface Sel {
  id: number;
  detail: DetailState;
  detailSeq: number;
  assignErr: string | null;
  renameErr: string | null;
  closeErr: string | null;
  postErr: string | null;
  labelErr: string | null;
  lastAssign: number;
  lastRename: number;
  comments: { status: "loading" | "loaded" | "error"; items: Comment[]; msg: string };
  accepted: Comment[];
  pending: Pending[];
  labels: { status: "loading" | "loaded" | "error"; base: string[]; msg: string };
  labelOps: LabelOp[];
  related: { status: "loading" | "loaded" | "error"; hits: Hit[]; msg: string; title: string } | null;
  relatedSeq: number;
  els: DetailEls;
}

interface DetailEls {
  root: HTMLElement;
  head: HTMLElement;
  body: HTMLElement;
  assign: HTMLButtonElement;
  errors: HTMLElement;
  related: HTMLElement;
  relatedSlot: HTMLElement;
  comments: HTMLElement;
  labels: HTMLElement;
}

export function mountIssues(container: HTMLElement, openHelp: OpenHelp): () => void {
  let alive = true;
  let user = "guest";
  let filter: Filter = "open";
  let list: ListState = { status: "loading" };
  let listSeq = 0;
  let closedBase: Issue[] = [];
  let rowError: string | null = null;
  let sel: Sel | null = null;

  // ---- static skeleton ----
  const userInput = el("input", {
    testid: "user",
    type: "text",
    value: user,
    "aria-label": "Current user",
    oninput: () => {
      user = userInput.value;
      render();
    },
  });
  const filterOpen = el("button", { testid: "filter-open", type: "button", onclick: () => setFilter("open") }, "open");
  const filterClosed = el("button", { testid: "filter-closed", type: "button", onclick: () => setFilter("closed") }, "closed");
  const rowErrorEl = el("div", { testid: "row-error", class: "error", role: "alert" });
  const listEl = el("div", { testid: "list", class: "list" });
  const detailEl = el("div", { testid: "detail", class: "detail" });

  setChildren(
    container,
    el("section", { class: "issues" },
      el("label", {}, "User ", userInput),
      el("div", { class: "filters", role: "group", "aria-label": "Filter" }, filterOpen, filterClosed),
      rowErrorEl,
      el("div", { class: "split" }, listEl, detailEl),
    ),
  );

  // ---- issue list ----
  function loadList(): void {
    const s = ++listSeq;
    const f = filter;
    list = { status: "loading" };
    api.fetchIssues(f).then(
      issues => {
        if (!alive || s !== listSeq) return;
        if (f === "open") store.setOpenBase(issues);
        else closedBase = issues.map(i => ({ ...i }));
        list = { status: "loaded" };
        store.notify();
      },
      e => {
        if (!alive || s !== listSeq) return;
        list = { status: "error", msg: errMsg(e) };
        render();
      },
    );
  }

  function setFilter(f: Filter): void {
    if (f === filter) return;
    filter = f;
    loadList();
    render();
  }

  function shownIssues(): Issue[] {
    if (list.status !== "loaded") return [];
    return filter === "open" ? store.visibleOpen() : closedBase.map(store.display);
  }

  const unBase = store.onBaseChange((id, change) => {
    closedBase = closedBase.map(i => (i.id === id ? { ...i, ...change } : i));
    if (sel && sel.id === id && sel.detail.status === "loaded" && change.title !== undefined) {
      sel.detail = { status: "loaded", d: { ...sel.detail.d, title: change.title } };
    }
  });

  // ---- shared actions ----
  function doAssign(id: number, fromRow: boolean): void {
    const who = user;
    const s = store.beginAssign(id, who);
    const selected = sel;
    if (fromRow) {
      rowError = null;
    } else if (selected) {
      selected.lastAssign = s;
      selected.assignErr = null;
    }
    store.notify();
    api.assign(id, who).then(
      r => {
        store.endAssign(id, s, r && typeof r.assignee === "string" ? r.assignee : who);
        store.notify();
      },
      e => {
        store.endAssign(id, s, null);
        if (alive) {
          if (fromRow) rowError = errMsg(e);
          else if (selected && sel === selected && selected.lastAssign === s) selected.assignErr = errMsg(e);
        }
        store.notify();
      },
    );
  }

  function doClose(id: number, fromRow: boolean): void {
    if (store.isClosing(id)) return;
    const selected = sel;
    if (fromRow) {
      rowError = null;
    } else if (selected) {
      selected.closeErr = null;
    }
    store.beginClose(id);
    store.notify();
    api.closeIssue(id).then(
      () => {
        store.endClose(id, true);
        store.notify();
      },
      e => {
        store.endClose(id, false);
        if (alive) {
          if (fromRow) rowError = errMsg(e);
          else if (selected && sel === selected) selected.closeErr = errMsg(e);
        }
        store.notify();
      },
    );
  }

  // ---- selection / detail ----
  function select(id: number): void {
    if (sel && sel.id === id) return;
    const els = buildDetail(id);
    sel = {
      id,
      detail: { status: "loading" },
      detailSeq: 0,
      assignErr: null,
      renameErr: null,
      closeErr: null,
      postErr: null,
      labelErr: null,
      lastAssign: 0,
      lastRename: 0,
      comments: { status: "loading", items: [], msg: "" },
      accepted: [],
      pending: [],
      labels: { status: "loading", base: [], msg: "" },
      labelOps: [],
      related: null,
      relatedSeq: 0,
      els,
    };
    setChildren(detailEl, els.root);
    const me = sel;
    loadDetail(me);
    api.fetchComments(id).then(
      cs => {
        if (!alive || sel !== me) return;
        const items = cs.map(c => ({ author: c.author, text: c.text }));
        // comments accepted while these loaded: keep the ones the answer lacks
        const extra = me.accepted.filter(a => !items.some(c => c.author === a.author && c.text === a.text));
        me.comments = { status: "loaded", items: [...items, ...extra], msg: "" };
        me.accepted = [];
        render();
      },
      e => {
        if (!alive || sel !== me) return;
        me.comments = { status: "error", items: [], msg: errMsg(e) };
        render();
      },
    );
    api.fetchLabels(id).then(
      ls => {
        if (!alive || sel !== me) return;
        me.labels = { status: "loaded", base: [...ls], msg: "" };
        render();
      },
      e => {
        if (!alive || sel !== me) return;
        me.labels = { status: "error", base: [], msg: errMsg(e) };
        render();
      },
    );
    render();
  }

  function loadDetail(me: Sel): void {
    const s = ++me.detailSeq;
    me.detail = { status: "loading" };
    me.related = null;
    me.relatedSeq++;
    api.fetchIssue(me.id).then(
      d => {
        if (!alive || sel !== me || s !== me.detailSeq) return;
        if (d === null) {
          me.detail = { status: "notfound" };
        } else {
          me.detail = { status: "loaded", d: { id: d.id, title: d.title, body: d.body } };
          loadRelated(me, d.title);
        }
        render();
      },
      e => {
        if (!alive || sel !== me || s !== me.detailSeq) return;
        me.detail = { status: "error", msg: errMsg(e) };
        render();
      },
    );
  }

  function loadRelated(me: Sel, title: string): void {
    const s = ++me.relatedSeq;
    me.related = { status: "loading", hits: [], msg: "", title };
    api.search(title).then(
      hits => {
        if (!alive || sel !== me || s !== me.relatedSeq || !me.related) return;
        me.related = { status: "loaded", hits: hits.map(h => ({ id: h.id, name: h.name })), msg: "", title };
        render();
      },
      e => {
        if (!alive || sel !== me || s !== me.relatedSeq || !me.related) return;
        me.related = { status: "error", hits: [], msg: errMsg(e), title };
        render();
      },
    );
  }

  function shownLabels(me: Sel): string[] {
    let ls = [...me.labels.base];
    for (const op of me.labelOps) {
      if (op.kind === "add") {
        if (!ls.includes(op.label)) ls.push(op.label);
      } else {
        ls = ls.filter(l => l !== op.label);
      }
    }
    return ls;
  }

  function labelChange(me: Sel, kind: "add" | "remove", label: string): void {
    const op: LabelOp = { seq: store.nextSeq(), kind, label };
    me.labelOps.push(op);
    me.labelErr = null;
    render();
    const call = kind === "add" ? api.addLabel(me.id, label) : api.removeLabel(me.id, label);
    call.then(
      ls => {
        if (!alive || sel !== me) return;
        me.labelOps = me.labelOps.filter(o => o !== op);
        if (Array.isArray(ls)) me.labels = { status: "loaded", base: [...ls], msg: "" };
        render();
      },
      e => {
        if (!alive || sel !== me) return;
        me.labelOps = me.labelOps.filter(o => o !== op);
        me.labelErr = errMsg(e);
        render();
      },
    );
  }

  function buildDetail(id: number): DetailEls {
    const head = el("h2", { class: "detail-head" });
    const body = el("p", { class: "detail-body" });
    const retry = el("button", { testid: "retry", type: "button", onclick: () => sel && sel.id === id && loadDetail(sel) }, "retry");
    const assign = el("button", { testid: "assign", type: "button", onclick: () => doAssign(id, false) });
    const titleInput = el("input", { testid: "title-input", type: "text", value: "", placeholder: "New title", "aria-label": "New title" });
    const renameBtn = el("button", {
      testid: "rename",
      type: "button",
      onclick: () => {
        const me = sel;
        if (!me || me.id !== id) return;
        const title = titleInput.value.trim();
        if (!title) return;
        const s = store.beginRename(id, title);
        me.lastRename = s;
        me.renameErr = null;
        store.notify();
        api.renameIssue(id, title).then(
          r => {
            store.endRename(id, s, r && typeof r.title === "string" ? r.title : title);
            store.notify();
          },
          e => {
            store.endRename(id, s, null);
            if (alive && sel === me && me.lastRename === s) me.renameErr = errMsg(e);
            store.notify();
          },
        );
      },
    }, "rename");
    const closeBtn = el("button", { testid: "close", type: "button", onclick: () => doClose(id, false) }, "close");
    const errors = el("div", { class: "errors", role: "alert" });
    const relatedSlot = el("div", { class: "related-slot" });
    const related = el("div", { testid: "related", class: "related" });
    const comments = el("div", { testid: "comments", class: "comments" });
    const commentInput = el("input", { testid: "comment-input", type: "text", value: "", placeholder: "Comment", "aria-label": "Comment" });
    const postBtn = el("button", {
      testid: "post",
      type: "button",
      onclick: () => {
        const me = sel;
        if (!me || me.id !== id) return;
        const text = commentInput.value.trim();
        if (!text) return;
        const author = user;
        const p: Pending = { key: store.nextSeq(), author, text };
        me.pending.push(p);
        me.postErr = null;
        commentInput.value = "";
        render();
        api.addComment(id, author, text).then(
          c => {
            if (!alive || sel !== me) return;
            me.pending = me.pending.filter(x => x !== p);
            const added = { author: c && typeof c.author === "string" ? c.author : author, text: c && typeof c.text === "string" ? c.text : text };
            if (me.comments.status === "loaded") me.comments.items.push(added);
            else me.accepted.push(added);
            render();
          },
          e => {
            if (!alive || sel !== me) return;
            me.pending = me.pending.filter(x => x !== p);
            me.postErr = errMsg(e);
            render();
          },
        );
      },
    }, "post");
    const labels = el("div", { testid: "labels", class: "labels" });
    const labelInput = el("input", { testid: "label-input", type: "text", value: "", placeholder: "Label", "aria-label": "Label" });
    const addBtn = el("button", {
      testid: "add-label",
      type: "button",
      onclick: () => {
        const me = sel;
        if (!me || me.id !== id) return;
        const label = labelInput.value.trim();
        if (!label) return;
        if (shownLabels(me).includes(label)) return;
        labelInput.value = "";
        labelChange(me, "add", label);
      },
    }, "add label");

    const onEnter = (input: HTMLInputElement, btn: HTMLButtonElement) =>
      input.addEventListener("keydown", e => {
        if (e.key === "Enter") btn.click();
      });
    onEnter(titleInput, renameBtn);
    onEnter(commentInput, postBtn);
    onEnter(labelInput, addBtn);

    const root = el("div", { class: "detail-inner" },
      head,
      body,
      el("div", { class: "actions" }, retry, assign, closeBtn),
      el("div", { class: "rename" }, titleInput, renameBtn),
      errors,
      relatedSlot,
      el("h3", {}, "Labels"),
      labels,
      el("div", { class: "add-label" }, labelInput, addBtn),
      el("h3", {}, "Comments"),
      comments,
      el("div", { class: "post" }, commentInput, postBtn),
    );
    return { root, head, body, assign, errors, related, relatedSlot, comments, labels };
  }

  // ---- render ----
  function renderList(): void {
    filterOpen.setAttribute("aria-pressed", String(filter === "open"));
    filterClosed.setAttribute("aria-pressed", String(filter === "closed"));
    if (list.status === "loading") {
      setChildren(listEl, `loading ${filter} issues`);
      return;
    }
    if (list.status === "error") {
      setChildren(listEl, el("div", { class: "error" }, `list error: ${list.msg}`));
      return;
    }
    const issues = shownIssues();
    setChildren(
      listEl,
      el("ul", {},
        issues.map(i =>
          el("li", { class: sel && sel.id === i.id ? "row selected" : "row" },
            el("span", {
              testid: "issue",
              class: "issue",
              role: "button",
              tabindex: 0,
              onclick: () => select(i.id),
              onkeydown: (e: Event) => {
                if ((e as KeyboardEvent).key === "Enter") select(i.id);
              },
            }, `#${i.id} ${i.title} (${i.assignee ?? "unassigned"})`),
            " ",
            el("button", { testid: "row-assign", type: "button", onclick: () => doAssign(i.id, true) }, `assign to ${user}`),
            filter === "open" && el("button", { testid: "row-close", type: "button", onclick: () => doClose(i.id, true) }, "close"),
          ),
        ),
      ),
    );
  }

  function renderDetail(): void {
    if (!sel) {
      setChildren(detailEl, "select an issue");
      return;
    }
    const me = sel;
    const e = me.els;
    const d = me.detail;
    if (d.status === "loading") {
      setText(e.head, `loading #${me.id}`);
      setText(e.body, "");
    } else if (d.status === "notfound") {
      setText(e.head, `detail error: issue #${me.id} not found`);
      setText(e.body, "");
    } else if (d.status === "error") {
      setText(e.head, `detail error: ${d.msg}`);
      setText(e.body, "");
    } else {
      setText(e.head, `#${me.id} ${store.displayTitle(me.id, d.d.title)}`);
      setText(e.body, d.d.body);
    }
    setText(e.assign, `assign to ${user}`);

    const errs: string[] = [];
    if (me.assignErr !== null) errs.push(me.assignErr);
    if (me.renameErr !== null) errs.push(`rename error: ${me.renameErr}`);
    if (me.closeErr !== null) errs.push(`close error: ${me.closeErr}`);
    if (me.postErr !== null) errs.push(`post error: ${me.postErr}`);
    if (me.labelErr !== null) errs.push(`label error: ${me.labelErr}`);
    setChildren(e.errors, errs.map(t => el("div", { class: "error" }, t)));

    // related help
    if (d.status === "loaded" && me.related) {
      const r = me.related;
      if (r.status === "loading") setChildren(e.related, "finding related help");
      else if (r.status === "error") setChildren(e.related, `related help failed: ${r.msg}`);
      else if (r.hits.length === 0) setChildren(e.related, "no related help");
      else
        setChildren(
          e.related,
          r.hits.slice(0, 3).map(h =>
            el("button", { testid: "related-hit", type: "button", onclick: () => openHelp(r.title, r.hits, h.id) }, h.name),
          ),
        );
      if (e.related.parentNode !== e.relatedSlot) setChildren(e.relatedSlot, el("h3", {}, "Related help"), e.related);
    } else if (e.relatedSlot.firstChild) {
      setChildren(e.relatedSlot);
    }

    // comments
    const c = me.comments;
    const pendingRows = me.pending.map(p => el("li", { testid: "comment", class: "sending" }, `${p.author}: ${p.text} (sending…)`));
    if (c.status === "error") {
      setChildren(e.comments, el("div", { class: "error" }, `comments error: ${c.msg}`), pendingRows.length ? el("ul", {}, pendingRows) : null);
    } else if (c.status === "loading") {
      setChildren(e.comments, "loading comments", pendingRows.length ? el("ul", {}, pendingRows) : null);
    } else {
      setChildren(
        e.comments,
        el("ul", {}, c.items.map(x => el("li", { testid: "comment" }, `${x.author}: ${x.text}`)), pendingRows),
      );
    }

    // labels
    const l = me.labels;
    if (l.status === "loading") {
      setChildren(e.labels, "loading labels");
    } else if (l.status === "error") {
      setChildren(e.labels, el("div", { class: "error" }, `labels error: ${l.msg}`));
    } else {
      setChildren(
        e.labels,
        el("ul", {},
          shownLabels(me).map(label =>
            el("li", { class: "label-row" },
              el("span", { testid: "label", class: "label" }, label),
              " ",
              el("button", { testid: "remove-label", type: "button", onclick: () => labelChange(me, "remove", label) }, `remove ${label}`),
            ),
          ),
        ),
      );
    }
  }

  function render(): void {
    if (!alive) return;
    renderList();
    rowErrorEl.hidden = rowError === null;
    setText(rowErrorEl, rowError === null ? "" : `row error: ${rowError}`);
    renderDetail();
  }

  const unsub = store.subscribe(render);
  loadList();
  render();

  return () => {
    alive = false;
    unsub();
    unBase();
  };
}
