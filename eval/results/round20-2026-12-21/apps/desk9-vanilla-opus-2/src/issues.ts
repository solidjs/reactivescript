import {
  fetchIssues,
  fetchIssue,
  assign,
  renameIssue,
  closeIssue,
  fetchComments,
  addComment,
  fetchLabels,
  addLabel,
  removeLabel,
  search,
} from "./api.js";
import type { Issue, IssueDetail, Comment, Hit } from "./api";
import { h, replace, errMsg, setMessage, onEnter } from "./dom.js";
import type { HelpStart } from "./help.js";

type Filter = "open" | "closed";

export type IssuesHost = {
  setCount(n: number): void;
  openHelp(start: HelpStart): void;
};

/** An issue change sent to the server: shown at once, folded in when accepted, dropped when declined. */
type Op =
  | { seq: number; kind: "assign"; id: number; value: string }
  | { seq: number; kind: "rename"; id: number; value: string }
  | { seq: number; kind: "close"; id: number };

type Committed = { op: Op; at: number };

function applyToList(list: Issue[], op: Op, filter: Filter): Issue[] {
  switch (op.kind) {
    case "assign":
      return list.map(i => (i.id === op.id ? { ...i, assignee: op.value } : i));
    case "rename":
      return list.map(i => (i.id === op.id ? { ...i, title: op.value } : i));
    case "close":
      return filter === "open" ? list.filter(i => i.id !== op.id) : list;
  }
}

function applyToDetail(d: IssueDetail, op: Op): IssueDetail {
  return op.kind === "rename" && op.id === d.id ? { ...d, title: op.value } : d;
}

type Load<T> =
  | { status: "loading" }
  | { status: "ready"; value: T }
  | { status: "error"; message: string };

type LabelOp = { seq: number; kind: "add" | "remove"; label: string };

type Post = { key: number; author: string; text: string; sending: boolean };

type Selection = {
  id: number;
  token: number; // detail fetch token
  startedAt: number; // tick when the detail fetch started
  detail: { status: "loading" } | { status: "ready"; issue: IssueDetail } | { status: "missing" } | { status: "error"; message: string };
  errors: { assign: string; rename: string; close: string; post: string; label: string };
  lastAssignSeq: number;
  lastRenameSeq: number;
  comments: Load<Comment[]>;
  posts: Post[];
  labelBase: string[] | null;
  labelBaseSeq: number;
  labelStatus: { status: "loading" } | { status: "ready" } | { status: "error"; message: string };
  labelOps: LabelOp[];
  related: { status: "idle" } | { status: "loading"; q: string } | { status: "ready"; q: string; hits: Hit[] } | { status: "error"; q: string; message: string };
  relatedToken: number;
  // persistent elements
  el: {
    root: HTMLElement;
    head: HTMLElement;
    retry: HTMLButtonElement;
    assign: HTMLButtonElement;
    titleInput: HTMLInputElement;
    rename: HTMLButtonElement;
    close: HTMLButtonElement;
    errAssign: HTMLElement;
    errRename: HTMLElement;
    errClose: HTMLElement;
    errPost: HTMLElement;
    errLabel: HTMLElement;
    comments: HTMLElement;
    commentInput: HTMLInputElement;
    post: HTMLButtonElement;
    labels: HTMLElement;
    labelInput: HTMLInputElement;
    addLabel: HTMLButtonElement;
    related: HTMLElement;
  };
};

export function mountIssues(host: HTMLElement, app: IssuesHost): () => void {
  let alive = true;
  let tick = 0;
  let seq = 0;
  let filter: Filter = "open";
  let listToken = 0;
  let listStatus: { status: "loading" } | { status: "ready" } | { status: "error"; message: string } = { status: "loading" };
  const bases: { open: Issue[] | null; closed: Issue[] | null } = { open: null, closed: null };
  const pending: Op[] = [];
  const committed: Committed[] = [];
  let rowError = "";
  let sel: Selection | null = null;
  let postKey = 0;

  const userInput = h("input", { type: "text", testid: "user", id: "issues-user", value: "guest", autocomplete: "off" });
  const filterOpen = h("button", { type: "button", testid: "filter-open" }, "Open");
  const filterClosed = h("button", { type: "button", testid: "filter-closed" }, "Closed");
  const rowErrorEl = h("p", { testid: "row-error", class: "error", role: "alert" });
  const listEl = h("div", { testid: "list", "aria-live": "polite" });
  const detailEl = h("div", { testid: "detail" });

  host.appendChild(
    h(
      "div",
      { class: "issues-page" },
      h(
        "div",
        { class: "controls" },
        h("label", { for: "issues-user" }, "Current user"),
        userInput,
        h("span", { role: "group", "aria-label": "Filter" }, filterOpen, " ", filterClosed),
      ),
      h("div", { class: "issues" }, h("div", {}, rowErrorEl, listEl), detailEl),
    ),
  );

  const user = () => userInput.value;

  // ---------- issue list ----------

  function view(f: Filter): Issue[] | null {
    const base = bases[f];
    if (!base) return null;
    return pending.reduce((l, op) => applyToList(l, op, f), base);
  }

  function renderCount() {
    const open = view("open");
    if (open) app.setCount(open.length);
  }

  function renderList() {
    filterOpen.setAttribute("aria-pressed", String(filter === "open"));
    filterClosed.setAttribute("aria-pressed", String(filter === "closed"));
    setMessage(rowErrorEl, rowError);
    if (listStatus.status === "loading") {
      replace(listEl, h("p", { class: "muted" }, `loading ${filter} issues`));
    } else if (listStatus.status === "error") {
      replace(listEl, h("p", { class: "error" }, `list error: ${listStatus.message}`));
    } else {
      const items = view(filter) ?? [];
      const ul = h("ul");
      const who = user();
      for (const issue of items) {
        const selected = sel !== null && sel.id === issue.id;
        const row = h(
          "li",
          { class: "row" },
          h(
            "button",
            {
              type: "button",
              testid: "issue",
              class: selected ? "issue selected" : "issue",
              "aria-current": selected ? "true" : undefined,
              onclick: () => select(issue.id),
            },
            `#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`,
          ),
          h("button", { type: "button", testid: "row-assign", onclick: () => doAssign(issue.id, "row") }, `assign to ${who}`),
          filter === "open"
            ? h("button", { type: "button", testid: "row-close", onclick: () => doClose(issue.id, "row") }, "close")
            : null,
        );
        ul.appendChild(row);
      }
      if (items.length === 0) replace(listEl, h("p", { class: "muted" }, `no ${filter} issues`), ul);
      else replace(listEl, ul);
    }
    renderCount();
  }

  function loadList() {
    const token = ++listToken;
    const f = filter;
    const startedAt = tick;
    listStatus = { status: "loading" };
    renderList();
    fetchIssues(f).then(
      items => {
        if (!alive || token !== listToken) return;
        // changes the server accepted after this request went out may be missing from its answer
        let base = items;
        for (const c of committed) if (c.at > startedAt) base = applyToList(base, c.op, f);
        bases[f] = base;
        listStatus = { status: "ready" };
        renderList();
      },
      e => {
        if (!alive || token !== listToken) return;
        listStatus = { status: "error", message: errMsg(e) };
        renderList();
      },
    );
  }

  function setFilter(f: Filter) {
    if (f === filter && listStatus.status !== "error") return;
    filter = f;
    loadList();
  }

  // ---------- issue changes ----------

  function commit(op: Op) {
    tick++;
    committed.push({ op, at: tick });
    for (const f of ["open", "closed"] as const) {
      const b = bases[f];
      if (b) bases[f] = applyToList(b, op, f);
    }
    if (sel && sel.detail.status === "ready") sel.detail = { status: "ready", issue: applyToDetail(sel.detail.issue, op) };
  }

  function removePending(op: Op) {
    const i = pending.indexOf(op);
    if (i >= 0) pending.splice(i, 1);
  }

  /** Run an issue change: show it now, then keep or undo it by the server's answer. */
  function run(op: Op, call: Promise<unknown>, onDecline: (message: string) => void, accepted: (answer: unknown) => Op) {
    pending.push(op);
    renderAll();
    call.then(
      answer => {
        if (!alive) return;
        removePending(op);
        commit(accepted(answer));
        renderAll();
      },
      e => {
        if (!alive) return;
        removePending(op);
        onDecline(errMsg(e));
        renderAll();
      },
    );
  }

  function rowDecline(message: string) {
    rowError = `row error: ${message}`;
  }

  function doAssign(id: number, from: "row" | "detail") {
    const who = user();
    if (who.trim() === "") return;
    const op: Op = { seq: ++seq, kind: "assign", id, value: who };
    const s = from === "detail" ? sel : null;
    if (from === "row") rowError = "";
    if (s) {
      s.errors.assign = "";
      s.lastAssignSeq = op.seq;
    }
    run(
      op,
      assign(id, who),
      message => {
        if (from === "row") rowDecline(message);
        else if (s && sel === s && s.lastAssignSeq === op.seq) s.errors.assign = `assign error: ${message}`;
      },
      answer => {
        const a = answer as { id: number; assignee: string } | null;
        return { ...op, value: a && typeof a.assignee === "string" ? a.assignee : who };
      },
    );
  }

  function doClose(id: number, from: "row" | "detail") {
    const op: Op = { seq: ++seq, kind: "close", id };
    const s = from === "detail" ? sel : null;
    if (from === "row") rowError = "";
    if (s) s.errors.close = "";
    run(
      op,
      closeIssue(id),
      message => {
        if (from === "row") rowDecline(message);
        else if (s && sel === s) s.errors.close = `close error: ${message}`;
      },
      () => op,
    );
  }

  function doRename() {
    const s = sel;
    if (!s) return;
    const title = s.el.titleInput.value.trim();
    if (title === "") return;
    const op: Op = { seq: ++seq, kind: "rename", id: s.id, value: title };
    s.errors.rename = "";
    s.lastRenameSeq = op.seq;
    run(
      op,
      renameIssue(s.id, title),
      message => {
        if (sel === s && s.lastRenameSeq === op.seq) s.errors.rename = `rename error: ${message}`;
      },
      answer => {
        const a = answer as { id: number; title: string } | null;
        return { ...op, value: a && typeof a.title === "string" ? a.title : title };
      },
    );
  }

  // ---------- detail ----------

  function detailTitle(s: Selection): IssueDetail | null {
    if (s.detail.status !== "ready") return null;
    return pending.reduce((d, op) => applyToDetail(d, op), s.detail.issue);
  }

  function select(id: number) {
    if (sel && sel.id === id) return;
    const root = h("div", { class: "detail-body" });
    const el: Selection["el"] = {
      root,
      head: h("div", { "aria-live": "polite" }),
      retry: h("button", { type: "button", testid: "retry" }, "retry"),
      assign: h("button", { type: "button", testid: "assign" }),
      titleInput: h("input", { type: "text", testid: "title-input", "aria-label": "New title", placeholder: "New title" }),
      rename: h("button", { type: "button", testid: "rename" }, "rename"),
      close: h("button", { type: "button", testid: "close" }, "close"),
      errAssign: h("p", { class: "error", role: "alert" }),
      errRename: h("p", { class: "error", role: "alert" }),
      errClose: h("p", { class: "error", role: "alert" }),
      errPost: h("p", { class: "error", role: "alert" }),
      errLabel: h("p", { class: "error", role: "alert" }),
      comments: h("div", { testid: "comments" }),
      commentInput: h("input", { type: "text", testid: "comment-input", "aria-label": "Comment", placeholder: "Add a comment" }),
      post: h("button", { type: "button", testid: "post" }, "post"),
      labels: h("div", { testid: "labels" }),
      labelInput: h("input", { type: "text", testid: "label-input", "aria-label": "Label", placeholder: "Add a label" }),
      addLabel: h("button", { type: "button", testid: "add-label" }, "add label"),
      related: h("div", { testid: "related" }),
    };
    const s: Selection = {
      id,
      token: 0,
      startedAt: tick,
      detail: { status: "loading" },
      errors: { assign: "", rename: "", close: "", post: "", label: "" },
      lastAssignSeq: 0,
      lastRenameSeq: 0,
      comments: { status: "loading" },
      posts: [],
      labelBase: null,
      labelBaseSeq: 0,
      labelStatus: { status: "loading" },
      labelOps: [],
      related: { status: "idle" },
      relatedToken: 0,
      el,
    };
    sel = s;

    el.retry.addEventListener("click", () => loadDetail(s));
    el.assign.addEventListener("click", () => doAssign(s.id, "detail"));
    el.rename.addEventListener("click", doRename);
    onEnter(el.titleInput, doRename);
    el.close.addEventListener("click", () => doClose(s.id, "detail"));
    el.post.addEventListener("click", () => doPost(s));
    onEnter(el.commentInput, () => doPost(s));
    el.addLabel.addEventListener("click", () => doAddLabel(s));
    onEnter(el.labelInput, () => doAddLabel(s));

    append(
      root,
      el.head,
      h("div", { class: "controls" }, el.retry, el.assign, el.close),
      h("div", { class: "controls" }, el.titleInput, el.rename),
      el.errAssign,
      el.errRename,
      el.errClose,
      h("section", {}, h("h3", {}, "Labels"), el.labels, h("div", { class: "controls" }, el.labelInput, el.addLabel), el.errLabel),
      h("section", {}, h("h3", {}, "Comments"), el.comments, h("div", { class: "controls" }, el.commentInput, el.post), el.errPost),
      h("section", {}, h("h3", {}, "Related help"), el.related),
    );
    replace(detailEl, root);

    loadDetail(s);
    loadComments(s);
    loadLabels(s);
    renderAll();
  }

  function loadDetail(s: Selection) {
    const token = ++s.token;
    s.startedAt = tick;
    const startedAt = tick;
    s.detail = { status: "loading" };
    renderDetail();
    fetchIssue(s.id).then(
      d => {
        if (!alive || sel !== s || token !== s.token) return;
        if (d === null) {
          s.detail = { status: "missing" };
        } else {
          let issue = d;
          for (const c of committed) if (c.at > startedAt) issue = applyToDetail(issue, c.op);
          s.detail = { status: "ready", issue };
          loadRelated(s, d.title);
        }
        renderDetail();
      },
      e => {
        if (!alive || sel !== s || token !== s.token) return;
        s.detail = { status: "error", message: errMsg(e) };
        renderDetail();
      },
    );
  }

  function loadRelated(s: Selection, q: string) {
    if ((s.related.status === "loading" || s.related.status === "ready") && s.related.q === q) return;
    const token = ++s.relatedToken;
    s.related = { status: "loading", q };
    search(q).then(
      hits => {
        if (!alive || sel !== s || token !== s.relatedToken) return;
        s.related = { status: "ready", q, hits };
        renderDetail();
      },
      e => {
        if (!alive || sel !== s || token !== s.relatedToken) return;
        s.related = { status: "error", q, message: errMsg(e) };
        renderDetail();
      },
    );
  }

  function loadComments(s: Selection) {
    fetchComments(s.id).then(
      cs => {
        if (!alive || sel !== s) return;
        s.comments = { status: "ready", value: cs };
        renderDetail();
      },
      e => {
        if (!alive || sel !== s) return;
        s.comments = { status: "error", message: errMsg(e) };
        renderDetail();
      },
    );
  }

  function doPost(s: Selection) {
    const text = s.el.commentInput.value;
    const author = user();
    if (text.trim() === "" || author.trim() === "") return;
    const p: Post = { key: ++postKey, author, text, sending: true };
    s.posts.push(p);
    s.errors.post = "";
    s.el.commentInput.value = "";
    renderDetail();
    addComment(s.id, author, text).then(
      c => {
        if (!alive || sel !== s) return;
        p.sending = false;
        if (c && typeof c.author === "string" && typeof c.text === "string") {
          p.author = c.author;
          p.text = c.text;
        }
        renderDetail();
      },
      e => {
        if (!alive || sel !== s) return;
        const i = s.posts.indexOf(p);
        if (i >= 0) s.posts.splice(i, 1);
        s.errors.post = `post error: ${errMsg(e)}`;
        renderDetail();
      },
    );
  }

  function loadLabels(s: Selection) {
    fetchLabels(s.id).then(
      ls => {
        if (!alive || sel !== s) return;
        // a change the server answered already gave newer labels than this
        if (s.labelBaseSeq === 0) s.labelBase = ls;
        s.labelStatus = { status: "ready" };
        renderDetail();
      },
      e => {
        if (!alive || sel !== s) return;
        if (s.labelBaseSeq === 0) s.labelStatus = { status: "error", message: errMsg(e) };
        renderDetail();
      },
    );
  }

  function applyLabelOp(ls: string[], op: LabelOp): string[] {
    if (op.kind === "add") return ls.includes(op.label) ? ls : [...ls, op.label];
    return ls.filter(l => l !== op.label);
  }

  function labelView(s: Selection): string[] {
    return s.labelOps.reduce(applyLabelOp, s.labelBase ?? []);
  }

  function runLabelOp(s: Selection, op: LabelOp, call: Promise<string[]>) {
    s.labelOps.push(op);
    s.errors.label = "";
    renderDetail();
    const done = () => {
      const i = s.labelOps.indexOf(op);
      if (i >= 0) s.labelOps.splice(i, 1);
    };
    call.then(
      ls => {
        if (!alive || sel !== s) return;
        done();
        if (op.seq > s.labelBaseSeq && Array.isArray(ls)) {
          s.labelBase = ls;
          s.labelBaseSeq = op.seq;
          s.labelStatus = { status: "ready" };
        } else if (s.labelBase) {
          s.labelBase = applyLabelOp(s.labelBase, op);
        }
        renderDetail();
      },
      e => {
        if (!alive || sel !== s) return;
        done();
        s.errors.label = `label error: ${errMsg(e)}`;
        renderDetail();
      },
    );
  }

  function doAddLabel(s: Selection) {
    const label = s.el.labelInput.value.trim();
    if (label === "") return;
    if (labelView(s).includes(label)) return;
    s.el.labelInput.value = "";
    runLabelOp(s, { seq: ++seq, kind: "add", label }, addLabel(s.id, label));
  }

  function doRemoveLabel(s: Selection, label: string) {
    if (!labelView(s).includes(label)) return;
    runLabelOp(s, { seq: ++seq, kind: "remove", label }, removeLabel(s.id, label));
  }

  function renderDetail() {
    const s = sel;
    if (!s) {
      replace(detailEl, h("p", { class: "muted" }, "select an issue"));
      return;
    }
    const el = s.el;
    // heading
    switch (s.detail.status) {
      case "loading":
        replace(el.head, h("p", { class: "muted" }, `loading #${s.id}`));
        break;
      case "missing":
        replace(el.head, h("p", { class: "error" }, `detail error: issue #${s.id} not found`));
        break;
      case "error":
        replace(el.head, h("p", { class: "error" }, `detail error: ${s.detail.message}`));
        break;
      case "ready": {
        const d = detailTitle(s)!;
        replace(el.head, h("h2", {}, `#${d.id} ${d.title}`), h("p", {}, d.body));
        break;
      }
    }
    el.assign.textContent = `assign to ${user()}`;
    setMessage(el.errAssign, s.errors.assign);
    setMessage(el.errRename, s.errors.rename);
    setMessage(el.errClose, s.errors.close);
    setMessage(el.errPost, s.errors.post);
    setMessage(el.errLabel, s.errors.label);

    // comments
    const cparts: (Node | string)[] = [];
    if (s.comments.status === "loading") cparts.push(h("p", { class: "muted" }, "loading comments"));
    if (s.comments.status === "error") cparts.push(h("p", { class: "error" }, `comments error: ${s.comments.message}`));
    const cl = h("ul");
    if (s.comments.status === "ready") {
      for (const c of s.comments.value) cl.appendChild(h("li", { testid: "comment" }, `${c.author}: ${c.text}`));
    }
    for (const p of s.posts) {
      cl.appendChild(
        h("li", { testid: "comment", class: p.sending ? "pending" : undefined }, `${p.author}: ${p.text}${p.sending ? " (sending…)" : ""}`),
      );
    }
    cparts.push(cl);
    replace(el.comments, ...cparts);

    // labels
    const lparts: (Node | string)[] = [];
    if (s.labelStatus.status === "loading") lparts.push(h("p", { class: "muted" }, "loading labels"));
    if (s.labelStatus.status === "error") lparts.push(h("p", { class: "error" }, `labels error: ${s.labelStatus.message}`));
    const ll = h("ul");
    for (const label of labelView(s)) {
      ll.appendChild(
        h(
          "li",
          { class: "label-chip" },
          h("span", { testid: "label" }, label),
          h("button", { type: "button", testid: "remove-label", onclick: () => doRemoveLabel(s, label) }, `remove ${label}`),
        ),
      );
    }
    lparts.push(ll);
    replace(el.labels, ...lparts);

    // related help
    if (s.detail.status !== "ready" || s.related.status === "idle") {
      el.related.hidden = true;
      replace(el.related);
    } else {
      el.related.hidden = false;
      const r = s.related;
      if (r.status === "loading") replace(el.related, h("p", { class: "muted" }, "finding related help"));
      else if (r.status === "error") replace(el.related, h("p", { class: "error" }, `related help failed: ${r.message}`));
      else if (r.hits.length === 0) replace(el.related, h("p", { class: "muted" }, "no related help"));
      else {
        const q = r.q;
        const all = r.hits;
        replace(
          el.related,
          h(
            "div",
            { class: "controls" },
            ...all.slice(0, 3).map(hit =>
              h(
                "button",
                { type: "button", testid: "related-hit", onclick: () => app.openHelp({ query: q, hit, hits: all }) },
                hit.name,
              ),
            ),
          ),
        );
      }
    }
  }

  function renderAll() {
    renderList();
    renderDetail();
  }

  userInput.addEventListener("input", renderAll);
  filterOpen.addEventListener("click", () => setFilter("open"));
  filterClosed.addEventListener("click", () => setFilter("closed"));

  renderDetail();
  loadList();

  return () => {
    alive = false;
  };
}

function append(el: Node, ...children: Node[]) {
  for (const c of children) el.appendChild(c);
}
