import type { Comment, Hit, Issue, IssueDetail, Item, Settings } from "./api";

export type Page = "issues" | "help" | "settings";
export type Filter = "open" | "closed";
/** where an issue action was started: a list row or the detail pane */
export type Scope = "row" | "detail";

export type Status<T> =
  | { s: "idle" }
  | { s: "loading" }
  | { s: "ok"; v: T }
  | { s: "error"; message: string };

let lastToken = 0;

/**
 * A token no earlier request carries. Every request records the token it was started with, and its
 * answer is applied only while that token is still the latest one for what it belongs to.
 */
export function nextToken(): number {
  lastToken += 1;
  return lastToken;
}

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export interface Post {
  key: number;
  author: string;
  text: string;
  sending: boolean;
}

export interface IssuesState {
  user: string;
  filter: Filter;
  listToken: number;
  list: Status<Issue[]>;
  /** ids closed from the open list in this visit, pending or accepted; they stay out of the open rows */
  closed: number[];
  rowToken: number;
  rowError: string | null;
  selected: number | null;
  detailToken: number;
  detail: Status<IssueDetail | null>;
  titleInput: string;
  assignToken: number;
  assignError: string | null;
  renameToken: number;
  renameError: string | null;
  closeToken: number;
  closeError: string | null;
  commentsToken: number;
  comments: Status<Comment[]>;
  commentInput: string;
  posts: Post[];
  postToken: number;
  postError: string | null;
  labelsToken: number;
  labels: Status<string[]>;
  labelInput: string;
  labelToken: number;
  labelError: string | null;
  relatedFor: { token: number; title: string } | null;
  related: Status<Hit[]>;
}

export interface HelpState {
  query: string;
  searchReq: { token: number; q: string } | null;
  searching: boolean;
  searchError: string | null;
  results: { for: string; hits: Hit[] } | null;
  selected: number | null;
  itemToken: number;
  item: Status<Item | null>;
}

export interface SettingsState {
  loadToken: number;
  load: Status<Settings>;
  draft: Settings | null;
  saved: Settings | null;
  pending: Settings | null;
  saveToken: number;
  saveError: string | null;
}

export interface AppState {
  page: Page;
  /** the open-issue count; kept across pages */
  openCount: number | null;
  issues: IssuesState;
  help: HelpState;
  settings: SettingsState;
}

export type Action =
  | { type: "open"; page: Page; token: number; seed: { query: string; id: number } | null }
  | { type: "listOk"; token: number; issues: Issue[] }
  | { type: "listErr"; token: number; message: string }
  | { type: "user"; value: string }
  | { type: "filter"; filter: Filter; token: number }
  | { type: "select"; id: number; token: number }
  | { type: "detailOk"; token: number; issue: IssueDetail | null }
  | { type: "detailErr"; token: number; message: string }
  | { type: "retryDetail"; token: number }
  | { type: "relatedOk"; token: number; hits: Hit[] }
  | { type: "relatedErr"; token: number; message: string }
  | { type: "titleInput"; value: string }
  | { type: "assignStart"; id: number; user: string; token: number; scope: Scope }
  | { type: "assignErr"; id: number; prev: string | null; token: number; scope: Scope; message: string }
  | { type: "renameStart"; id: number; title: string; token: number }
  | { type: "renameErr"; id: number; prev: string | null; token: number; message: string }
  | { type: "closeStart"; id: number; token: number; scope: Scope }
  | { type: "closeErr"; id: number; token: number; scope: Scope; message: string }
  | { type: "commentsOk"; token: number; comments: Comment[] }
  | { type: "commentsErr"; token: number; message: string }
  | { type: "commentInput"; value: string }
  | { type: "postStart"; id: number; key: number; author: string; text: string }
  | { type: "postOk"; key: number }
  | { type: "postErr"; id: number; key: number; message: string }
  | { type: "labelsOk"; token: number; labels: string[] }
  | { type: "labelsErr"; token: number; message: string }
  | { type: "labelInput"; value: string }
  | { type: "labelAddStart"; id: number; label: string; token: number }
  | { type: "labelAddErr"; id: number; label: string; token: number; message: string }
  | { type: "labelRemoveStart"; id: number; label: string; index: number; token: number }
  | { type: "labelRemoveErr"; id: number; label: string; index: number; token: number; message: string }
  | { type: "helpQuery"; query: string; token: number }
  | { type: "searchOk"; token: number; q: string; hits: Hit[] }
  | { type: "searchErr"; token: number; message: string }
  | { type: "helpSelect"; id: number; token: number }
  | { type: "itemOk"; token: number; item: Item | null }
  | { type: "itemErr"; token: number; message: string }
  | { type: "settingsRetry"; token: number }
  | { type: "settingsLoadOk"; token: number; settings: Settings }
  | { type: "settingsLoadErr"; token: number; message: string }
  | { type: "draft"; patch: Partial<Settings> }
  | { type: "saveStart"; token: number; snapshot: Settings }
  | { type: "saveOk"; token: number; settings: Settings }
  | { type: "saveErr"; token: number; message: string };

export function issuesInit(token: number): IssuesState {
  return {
    user: "guest",
    filter: "open",
    listToken: token,
    list: { s: "loading" },
    closed: [],
    rowToken: 0,
    rowError: null,
    selected: null,
    detailToken: 0,
    detail: { s: "idle" },
    titleInput: "",
    assignToken: 0,
    assignError: null,
    renameToken: 0,
    renameError: null,
    closeToken: 0,
    closeError: null,
    commentsToken: 0,
    comments: { s: "idle" },
    commentInput: "",
    posts: [],
    postToken: 0,
    postError: null,
    labelsToken: 0,
    labels: { s: "idle" },
    labelInput: "",
    labelToken: 0,
    labelError: null,
    relatedFor: null,
    related: { s: "idle" },
  };
}

export function helpInit(token: number, seed: { query: string; id: number } | null): HelpState {
  if (seed === null) {
    return {
      query: "",
      searchReq: null,
      searching: false,
      searchError: null,
      results: null,
      selected: null,
      itemToken: 0,
      item: { s: "idle" },
    };
  }
  const long = seed.query.length >= 2;
  return {
    query: seed.query,
    searchReq: long ? { token, q: seed.query } : null,
    searching: long,
    searchError: null,
    results: null,
    selected: seed.id,
    itemToken: token,
    item: { s: "loading" },
  };
}

export function settingsInit(token: number): SettingsState {
  return {
    loadToken: token,
    load: token === 0 ? { s: "idle" } : { s: "loading" },
    draft: null,
    saved: null,
    pending: null,
    saveToken: 0,
    saveError: null,
  };
}

export function initialState(): AppState {
  return {
    page: "issues",
    openCount: null,
    issues: issuesInit(nextToken()),
    help: helpInit(0, null),
    settings: settingsInit(0),
  };
}

function ui(app: AppState, patch: Partial<IssuesState>): AppState {
  return { ...app, issues: { ...app.issues, ...patch } };
}

function hx(app: AppState, patch: Partial<HelpState>): AppState {
  return { ...app, help: { ...app.help, ...patch } };
}

function sx(app: AppState, patch: Partial<SettingsState>): AppState {
  return { ...app, settings: { ...app.settings, ...patch } };
}

function mapList(i: IssuesState, f: (x: Issue) => Issue): Status<Issue[]> {
  return i.list.s === "ok" ? { s: "ok", v: i.list.v.map(f) } : i.list;
}

function retitle(i: IssuesState, id: number, title: string): Status<IssueDetail | null> {
  const d = i.detail;
  if (i.selected !== id || d.s !== "ok" || d.v === null) return d;
  return { s: "ok", v: { ...d.v, title } };
}

export function reducer(app: AppState, a: Action): AppState {
  const i = app.issues;
  const h = app.help;
  const st = app.settings;

  switch (a.type) {
    case "open": {
      if (a.page === app.page && a.seed === null) return app;
      return {
        page: a.page,
        openCount: app.openCount,
        issues: issuesInit(a.page === "issues" ? a.token : 0),
        help: helpInit(a.token, a.page === "help" ? a.seed : null),
        settings: settingsInit(a.page === "settings" ? a.token : 0),
      };
    }

    // ----- issues: the list and the open count
    case "listOk": {
      if (a.token !== i.listToken) return app;
      const next = ui(app, { list: { s: "ok", v: a.issues } });
      if (i.filter !== "open") return next;
      return { ...next, openCount: a.issues.filter(x => !i.closed.includes(x.id)).length };
    }
    case "listErr":
      return a.token === i.listToken ? ui(app, { list: { s: "error", message: a.message } }) : app;
    case "user":
      return ui(app, { user: a.value });
    case "filter":
      if (a.filter === i.filter) return app;
      return ui(app, { filter: a.filter, listToken: a.token, list: { s: "loading" } });

    // ----- issues: the detail
    case "select": {
      if (a.id === i.selected) return app;
      return ui(app, {
        selected: a.id,
        detailToken: a.token,
        detail: { s: "loading" },
        related: { s: "idle" },
        relatedFor: null,
        commentsToken: a.token,
        comments: { s: "loading" },
        labelsToken: a.token,
        labels: { s: "loading" },
        titleInput: "",
        assignToken: 0,
        assignError: null,
        renameToken: 0,
        renameError: null,
        closeToken: 0,
        closeError: null,
        posts: [],
        postToken: 0,
        postError: null,
        labelToken: 0,
        labelError: null,
      });
    }
    case "detailOk": {
      if (a.token !== i.detailToken) return app;
      if (a.issue === null) {
        return ui(app, { detail: { s: "ok", v: null }, related: { s: "idle" }, relatedFor: null });
      }
      return ui(app, {
        detail: { s: "ok", v: a.issue },
        related: { s: "loading" },
        relatedFor: { token: a.token, title: a.issue.title },
      });
    }
    case "detailErr":
      return a.token === i.detailToken ? ui(app, { detail: { s: "error", message: a.message } }) : app;
    case "retryDetail":
      return ui(app, { detailToken: a.token, detail: { s: "loading" }, related: { s: "idle" }, relatedFor: null });
    case "relatedOk":
      return a.token === i.detailToken ? ui(app, { related: { s: "ok", v: a.hits } }) : app;
    case "relatedErr":
      return a.token === i.detailToken ? ui(app, { related: { s: "error", message: a.message } }) : app;
    case "titleInput":
      return ui(app, { titleInput: a.value });

    // ----- issues: assign
    case "assignStart": {
      const list = mapList(i, x => (x.id === a.id ? { ...x, assignee: a.user } : x));
      return a.scope === "row"
        ? ui(app, { list, rowToken: a.token, rowError: null })
        : ui(app, { list, assignToken: a.token, assignError: null });
    }
    case "assignErr": {
      const list = mapList(i, x => (x.id === a.id ? { ...x, assignee: a.prev } : x));
      if (a.scope === "row") {
        return ui(app, { list, rowError: i.rowToken === a.token ? a.message : i.rowError });
      }
      const shown = i.selected === a.id && i.assignToken === a.token;
      return ui(app, { list, assignError: shown ? a.message : i.assignError });
    }

    // ----- issues: rename
    case "renameStart": {
      const list = mapList(i, x => (x.id === a.id ? { ...x, title: a.title } : x));
      return ui(app, { list, detail: retitle(i, a.id, a.title), renameToken: a.token, renameError: null });
    }
    case "renameErr": {
      const prev = a.prev;
      const current = i.renameToken === a.token;
      const list = prev === null ? i.list : mapList(i, x => (x.id === a.id ? { ...x, title: prev } : x));
      const detail = current && prev !== null ? retitle(i, a.id, prev) : i.detail;
      const shown = current && i.selected === a.id;
      return ui(app, { list, detail, renameError: shown ? a.message : i.renameError });
    }

    // ----- issues: close (from a row or from the detail)
    case "closeStart": {
      if (i.closed.includes(a.id)) return app;
      const counted = i.filter === "open" && i.list.s === "ok" && i.list.v.some(x => x.id === a.id);
      const patch =
        a.scope === "row"
          ? { rowToken: a.token, rowError: null }
          : { closeToken: a.token, closeError: null };
      const next = ui(app, { closed: [...i.closed, a.id], ...patch });
      return counted && next.openCount !== null ? { ...next, openCount: next.openCount - 1 } : next;
    }
    case "closeErr": {
      const shownNow = i.filter === "open" && i.list.s === "ok" && i.list.v.some(x => x.id === a.id);
      const closed = i.closed.filter(x => x !== a.id);
      const errorPatch =
        a.scope === "row"
          ? { rowError: i.rowToken === a.token ? a.message : i.rowError }
          : { closeError: i.selected === a.id && i.closeToken === a.token ? a.message : i.closeError };
      const next = ui(app, { closed, ...errorPatch });
      return shownNow && next.openCount !== null ? { ...next, openCount: next.openCount + 1 } : next;
    }

    // ----- issues: comments
    case "commentsOk":
      return a.token === i.commentsToken ? ui(app, { comments: { s: "ok", v: a.comments } }) : app;
    case "commentsErr":
      return a.token === i.commentsToken ? ui(app, { comments: { s: "error", message: a.message } }) : app;
    case "commentInput":
      return ui(app, { commentInput: a.value });
    case "postStart": {
      if (i.selected !== a.id) return app;
      const post: Post = { key: a.key, author: a.author, text: a.text, sending: true };
      return ui(app, { posts: [...i.posts, post], commentInput: "", postToken: a.key, postError: null });
    }
    case "postOk":
      return ui(app, { posts: i.posts.map(p => (p.key === a.key ? { ...p, sending: false } : p)) });
    case "postErr": {
      const shown = i.selected === a.id && i.postToken === a.key;
      return ui(app, { posts: i.posts.filter(p => p.key !== a.key), postError: shown ? a.message : i.postError });
    }

    // ----- issues: labels
    case "labelsOk":
      return a.token === i.labelsToken ? ui(app, { labels: { s: "ok", v: a.labels } }) : app;
    case "labelsErr":
      return a.token === i.labelsToken ? ui(app, { labels: { s: "error", message: a.message } }) : app;
    case "labelInput":
      return ui(app, { labelInput: a.value });
    case "labelAddStart": {
      if (i.selected !== a.id || i.labels.s !== "ok") return app;
      return ui(app, {
        labels: { s: "ok", v: [...i.labels.v, a.label] },
        labelInput: "",
        labelToken: a.token,
        labelError: null,
      });
    }
    case "labelAddErr": {
      let labels = i.labels;
      if (i.selected === a.id && i.labels.s === "ok") {
        const idx = i.labels.v.lastIndexOf(a.label);
        if (idx >= 0) labels = { s: "ok", v: i.labels.v.filter((_, n) => n !== idx) };
      }
      const shown = i.selected === a.id && i.labelToken === a.token;
      return ui(app, { labels, labelError: shown ? a.message : i.labelError });
    }
    case "labelRemoveStart": {
      if (i.selected !== a.id || i.labels.s !== "ok") return app;
      const v = i.labels.v.filter((_, n) => n !== a.index);
      return ui(app, { labels: { s: "ok", v }, labelToken: a.token, labelError: null });
    }
    case "labelRemoveErr": {
      let labels = i.labels;
      if (i.selected === a.id && i.labels.s === "ok" && !i.labels.v.includes(a.label)) {
        const v = [...i.labels.v];
        v.splice(Math.min(a.index, v.length), 0, a.label);
        labels = { s: "ok", v };
      }
      const shown = i.selected === a.id && i.labelToken === a.token;
      return ui(app, { labels, labelError: shown ? a.message : i.labelError });
    }

    // ----- help
    case "helpQuery": {
      const long = a.query.length >= 2;
      return hx(app, {
        query: a.query,
        searchReq: long ? { token: a.token, q: a.query } : null,
        searching: long,
        searchError: null,
      });
    }
    case "searchOk": {
      if (h.searchReq?.token !== a.token) return app;
      return hx(app, { searching: false, searchError: null, results: { for: a.q, hits: a.hits } });
    }
    case "searchErr": {
      if (h.searchReq?.token !== a.token) return app;
      return hx(app, { searching: false, searchError: a.message, results: null });
    }
    case "helpSelect":
      return hx(app, { selected: a.id, itemToken: a.token, item: { s: "loading" } });
    case "itemOk":
      return a.token === h.itemToken ? hx(app, { item: { s: "ok", v: a.item } }) : app;
    case "itemErr":
      return a.token === h.itemToken ? hx(app, { item: { s: "error", message: a.message } }) : app;

    // ----- settings
    case "settingsRetry":
      return sx(app, { loadToken: a.token, load: { s: "loading" } });
    case "settingsLoadOk":
      if (a.token !== st.loadToken) return app;
      return sx(app, {
        load: { s: "ok", v: a.settings },
        draft: { ...a.settings },
        saved: a.settings,
        pending: null,
      });
    case "settingsLoadErr":
      return a.token === st.loadToken ? sx(app, { load: { s: "error", message: a.message } }) : app;
    case "draft":
      if (st.draft === null) return app;
      return sx(app, { draft: { ...st.draft, ...a.patch } });
    case "saveStart":
      return sx(app, { pending: a.snapshot, saveToken: a.token, saveError: null });
    case "saveOk":
      return a.token === st.saveToken ? sx(app, { saved: a.settings, pending: null }) : app;
    case "saveErr":
      return a.token === st.saveToken ? sx(app, { pending: null, saveError: a.message }) : app;
  }
}
