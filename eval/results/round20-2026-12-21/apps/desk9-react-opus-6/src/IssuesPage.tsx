import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import * as api from "./api.js";
import type { Comment, Hit, Issue, IssueDetail } from "./api.js";
import {
  applyOps,
  applyTitle,
  errorMessage,
  nextSeq,
  type HelpInit,
  type IssueOp,
  type RunIssueOp,
  type Snapshot,
} from "./shared";

type Filter = "open" | "closed";
type ListStatus = { status: "loading" } | { status: "ok" } | { status: "error"; message: string };

type Props = {
  openList: Snapshot<Issue[]> | null;
  setOpenList: Dispatch<SetStateAction<Snapshot<Issue[]> | null>>;
  ops: IssueOp[];
  runIssueOp: RunIssueOp;
  openHelp: (init: HelpInit) => void;
};

type Selection = { id: number; token: number };
type DetailState =
  | { status: "loading" }
  | { status: "ok"; data: IssueDetail | null; seq: number }
  | { status: "error"; message: string };
type Errors = { token: number; assign?: string; rename?: string; close?: string; post?: string; label?: string };
type ErrorKind = Exclude<keyof Errors, "token">;
type CommentsState = { status: "loading" } | { status: "ok"; data: Comment[] } | { status: "error"; message: string };
type Post = { id: number; author: string; text: string; sending: boolean };
type LabelsState = { token: number; status: "loading" | "ok" | "error"; base: string[]; seq: number; message: string };
type LabelOp = { id: number; kind: "add" | "remove"; label: string };
type RelatedState =
  | { title: string; status: "loading" }
  | { title: string; status: "ok"; hits: Hit[] }
  | { title: string; status: "error"; message: string };

type ListLoadCtx = {
  aliveRef: RefObject<boolean>;
  reqRef: RefObject<number>;
  setList: Dispatch<SetStateAction<ListStatus>>;
  setOpenList: Dispatch<SetStateAction<Snapshot<Issue[]> | null>>;
  setClosedList: Dispatch<SetStateAction<Snapshot<Issue[]> | null>>;
};

function startListLoad(filter: Filter, ctx: ListLoadCtx) {
  ctx.reqRef.current += 1;
  const req = ctx.reqRef.current;
  const seq = nextSeq();
  const current = () => ctx.aliveRef.current && ctx.reqRef.current === req;
  api.fetchIssues(filter).then(
    data => {
      if (!current()) return;
      if (filter === "open") ctx.setOpenList({ data, seq });
      else ctx.setClosedList({ data, seq });
      ctx.setList({ status: "ok" });
    },
    (e: unknown) => {
      if (!current()) return;
      ctx.setList({ status: "error", message: errorMessage(e) });
    },
  );
}

function applyLabelOps(base: string[], ops: LabelOp[]): string[] {
  let out = base;
  for (const o of ops) {
    if (o.kind === "add") {
      if (!out.includes(o.label)) out = [...out, o.label];
    } else {
      out = out.filter(l => l !== o.label);
    }
  }
  return out;
}

export function IssuesPage({ openList, setOpenList, ops, runIssueOp, openHelp }: Props) {
  const [user, setUser] = useState("guest");
  const [filter, setFilter] = useState<Filter>("open");
  const [list, setList] = useState<ListStatus>({ status: "loading" });
  const [closedList, setClosedList] = useState<Snapshot<Issue[]> | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const [sel, setSel] = useState<Selection | null>(null);
  const [detail, setDetail] = useState<DetailState>({ status: "loading" });
  const [errors, setErrors] = useState<Errors>({ token: 0 });
  const [titleInput, setTitleInput] = useState("");
  const [commentInput, setCommentInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [comments, setComments] = useState<CommentsState>({ status: "loading" });
  const [posts, setPosts] = useState<Post[]>([]);
  const [labels, setLabels] = useState<LabelsState>({ token: 0, status: "loading", base: [], seq: 0, message: "" });
  const [labelOps, setLabelOps] = useState<LabelOp[]>([]);
  const [related, setRelated] = useState<RelatedState | null>(null);

  const aliveRef = useRef(false);
  const listReqRef = useRef(0);
  const selRef = useRef(0);
  const detailReqRef = useRef(0);
  const relatedRef = useRef<{ title: string; failed: boolean } | null>(null);

  useEffect(() => {
    aliveRef.current = true;
    startListLoad("open", { aliveRef, reqRef: listReqRef, setList, setOpenList, setClosedList });
    return () => {
      aliveRef.current = false;
    };
  }, [setOpenList]);

  const changeFilter = (f: Filter) => {
    if (f === filter) return;
    setFilter(f);
    setList({ status: "loading" });
    startListLoad(f, { aliveRef, reqRef: listReqRef, setList, setOpenList, setClosedList });
  };

  // ----- errors -----
  const clearError = (token: number, kind: ErrorKind) =>
    setErrors(e => (e.token === token ? { ...e, [kind]: undefined } : e));
  const showError = (token: number, kind: ErrorKind, message: string) =>
    setErrors(e => (e.token === token ? { ...e, [kind]: message } : e));

  // ----- selection -----
  const findRelated = (title: string, token: number) => {
    const prev = relatedRef.current;
    if (prev && prev.title === title && !prev.failed) return;
    const mine = { title, failed: false };
    relatedRef.current = mine;
    setRelated({ title, status: "loading" });
    api.search(title).then(
      hits => {
        if (selRef.current !== token || relatedRef.current !== mine) return;
        setRelated({ title, status: "ok", hits });
      },
      (e: unknown) => {
        if (selRef.current !== token || relatedRef.current !== mine) return;
        mine.failed = true;
        setRelated({ title, status: "error", message: errorMessage(e) });
      },
    );
  };

  const loadDetail = (id: number, token: number) => {
    const seq = nextSeq();
    detailReqRef.current = seq;
    const current = () => selRef.current === token && detailReqRef.current === seq;
    api.fetchIssue(id).then(
      data => {
        if (!current()) return;
        setDetail({ status: "ok", data, seq });
        if (data) findRelated(data.title, token);
      },
      (e: unknown) => {
        if (!current()) return;
        setDetail({ status: "error", message: errorMessage(e) });
      },
    );
  };

  const select = (id: number) => {
    const token = nextSeq();
    selRef.current = token;
    relatedRef.current = null;
    setSel({ id, token });
    setDetail({ status: "loading" });
    setErrors({ token });
    setTitleInput("");
    setCommentInput("");
    setLabelInput("");
    setComments({ status: "loading" });
    setPosts([]);
    setLabels({ token, status: "loading", base: [], seq: 0, message: "" });
    setLabelOps([]);
    setRelated(null);

    loadDetail(id, token);

    api.fetchComments(id).then(
      data => {
        if (selRef.current === token) setComments({ status: "ok", data });
      },
      (e: unknown) => {
        if (selRef.current === token) setComments({ status: "error", message: errorMessage(e) });
      },
    );

    const labelSeq = nextSeq();
    api.fetchLabels(id).then(
      data => {
        setLabels(l => (l.token === token && labelSeq > l.seq ? { ...l, status: "ok", base: data, seq: labelSeq } : l));
      },
      (e: unknown) => {
        setLabels(l =>
          l.token === token && l.status === "loading" ? { ...l, status: "error", message: errorMessage(e) } : l,
        );
      },
    );
  };

  const retry = () => {
    if (!sel) return;
    setDetail({ status: "loading" });
    loadDetail(sel.id, sel.token);
  };

  // ----- issue actions -----
  const doAssign = (id: number, onStart: () => void, onDecline: (m: string) => void) => {
    const who = user.trim();
    if (!who) return;
    onStart();
    runIssueOp(id, "assign", who, () => api.assign(id, who).then(r => r.assignee), onDecline);
  };
  const doClose = (id: number, onStart: () => void, onDecline: (m: string) => void) => {
    onStart();
    runIssueOp(id, "close", "", () => api.closeIssue(id).then(() => undefined), onDecline);
  };

  const assignSelected = () => {
    if (!sel) return;
    const { id, token } = sel;
    doAssign(id, () => clearError(token, "assign"), m => showError(token, "assign", m));
  };
  const closeSelected = () => {
    if (!sel) return;
    const { id, token } = sel;
    doClose(id, () => clearError(token, "close"), m => showError(token, "close", m));
  };
  const renameSelected = () => {
    if (!sel) return;
    const title = titleInput.trim();
    if (!title) return;
    const { id, token } = sel;
    clearError(token, "rename");
    runIssueOp(id, "rename", title, () => api.renameIssue(id, title).then(r => r.title), m =>
      showError(token, "rename", m),
    );
  };
  const rowAssign = (id: number) =>
    doAssign(id, () => setRowError(null), m => setRowError(m));
  const rowClose = (id: number) =>
    doClose(id, () => setRowError(null), m => setRowError(m));

  // ----- comments -----
  const postComment = () => {
    if (!sel) return;
    const text = commentInput.trim();
    const author = user.trim();
    if (!text || !author) return;
    const { id, token } = sel;
    const pid = nextSeq();
    clearError(token, "post");
    setPosts(p => [...p, { id: pid, author, text, sending: true }]);
    setCommentInput("");
    api.addComment(id, author, text).then(
      c => setPosts(p => p.map(x => (x.id === pid ? { ...x, author: c.author, text: c.text, sending: false } : x))),
      (e: unknown) => {
        setPosts(p => p.filter(x => x.id !== pid));
        showError(token, "post", errorMessage(e));
      },
    );
  };

  // ----- labels -----
  const shownLabels = applyLabelOps(labels.base, labelOps);

  const changeLabel = (kind: "add" | "remove", label: string) => {
    if (!sel) return;
    const { id, token } = sel;
    const lid = nextSeq();
    clearError(token, "label");
    setLabelOps(o => [...o, { id: lid, kind, label }]);
    const call = kind === "add" ? api.addLabel(id, label) : api.removeLabel(id, label);
    call.then(
      answer => {
        setLabelOps(o => o.filter(x => x.id !== lid));
        setLabels(l => (l.token === token && lid > l.seq ? { ...l, status: "ok", base: answer, seq: lid } : l));
      },
      (e: unknown) => {
        setLabelOps(o => o.filter(x => x.id !== lid));
        showError(token, "label", errorMessage(e));
      },
    );
  };
  const addLabel = () => {
    const label = labelInput.trim();
    if (!label || shownLabels.includes(label)) return;
    setLabelInput("");
    changeLabel("add", label);
  };

  // ----- derived view -----
  let rows: Issue[] | null = null;
  if (list.status === "ok") {
    const snap = filter === "open" ? openList : closedList;
    rows = snap ? applyOps(snap.data, snap.seq, ops, filter === "open") : [];
  }

  const currentErrors = sel && errors.token === sel.token ? errors : null;
  const detailIssue = detail.status === "ok" ? detail.data : null;
  const heading =
    sel && detail.status === "ok" && detail.data
      ? `#${detail.data.id} ${applyTitle(detail.data.title, detail.data.id, detail.seq, ops)}`
      : "";

  return (
    <div className="issues">
      <div>
        <div className="toolbar">
          <label>
            User{" "}
            <input data-testid="user" value={user} onChange={e => setUser(e.target.value)} />
          </label>
          <button
            type="button"
            data-testid="filter-open"
            aria-pressed={filter === "open"}
            onClick={() => changeFilter("open")}
          >
            Open
          </button>
          <button
            type="button"
            data-testid="filter-closed"
            aria-pressed={filter === "closed"}
            onClick={() => changeFilter("closed")}
          >
            Closed
          </button>
        </div>
        <div data-testid="list" aria-live="polite">
          {list.status === "loading" && <p>loading {filter} issues</p>}
          {list.status === "error" && <p className="error">list error: {list.message}</p>}
          {rows && (
            <ul>
              {rows.map(issue => (
                <li key={issue.id}>
                  <button
                    type="button"
                    className="link"
                    data-testid="issue"
                    aria-current={sel?.id === issue.id}
                    onClick={() => select(issue.id)}
                  >
                    {`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`}
                  </button>{" "}
                  <button type="button" data-testid="row-assign" onClick={() => rowAssign(issue.id)}>
                    {`assign to ${user}`}
                  </button>
                  {filter === "open" && (
                    <>
                      {" "}
                      <button type="button" data-testid="row-close" onClick={() => rowClose(issue.id)}>
                        close
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        {rowError !== null && (
          <p className="error" data-testid="row-error" role="alert">
            {`row error: ${rowError}`}
          </p>
        )}
      </div>

      <div data-testid="detail" aria-live="polite">
        {!sel ? (
          <p>select an issue</p>
        ) : (
          <>
            {detail.status === "loading" && <p>{`loading #${sel.id}`}</p>}
            {detail.status === "error" && <p className="error">{`detail error: ${detail.message}`}</p>}
            {detail.status === "ok" && !detail.data && (
              <p className="error">{`detail error: issue #${sel.id} not found`}</p>
            )}
            {detailIssue && (
              <>
                <h2>{heading}</h2>
                <p>{detailIssue.body}</p>
              </>
            )}
            <div className="toolbar">
              <button type="button" data-testid="retry" onClick={retry}>
                retry
              </button>
              <button type="button" data-testid="assign" onClick={assignSelected}>
                {`assign to ${user}`}
              </button>
              <button type="button" data-testid="close" onClick={closeSelected}>
                close
              </button>
            </div>
            {currentErrors?.assign !== undefined && (
              <p className="error" role="alert">{`assign error: ${currentErrors.assign}`}</p>
            )}
            {currentErrors?.close !== undefined && (
              <p className="error" role="alert">{`close error: ${currentErrors.close}`}</p>
            )}
            <form
              className="toolbar"
              onSubmit={e => {
                e.preventDefault();
                renameSelected();
              }}
            >
              <input
                data-testid="title-input"
                aria-label="New title"
                value={titleInput}
                onChange={e => setTitleInput(e.target.value)}
              />
              <button type="submit" data-testid="rename">
                rename
              </button>
            </form>
            {currentErrors?.rename !== undefined && (
              <p className="error" role="alert">{`rename error: ${currentErrors.rename}`}</p>
            )}

            <section>
              <h3>Labels</h3>
              <div data-testid="labels">
                {labels.status === "loading" && <p>loading labels</p>}
                {labels.status === "error" && <p className="error">{`labels error: ${labels.message}`}</p>}
                {labels.status === "ok" && (
                  <ul>
                    {shownLabels.map(label => (
                      <li key={label}>
                        <span data-testid="label">{label}</span>{" "}
                        <button
                          type="button"
                          data-testid="remove-label"
                          onClick={() => changeLabel("remove", label)}
                        >
                          {`remove ${label}`}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <form
                className="toolbar"
                onSubmit={e => {
                  e.preventDefault();
                  addLabel();
                }}
              >
                <input
                  data-testid="label-input"
                  aria-label="New label"
                  value={labelInput}
                  onChange={e => setLabelInput(e.target.value)}
                />
                <button type="submit" data-testid="add-label">
                  add label
                </button>
              </form>
              {currentErrors?.label !== undefined && (
                <p className="error" role="alert">{`label error: ${currentErrors.label}`}</p>
              )}
            </section>

            <section>
              <h3>Comments</h3>
              <div data-testid="comments">
                {comments.status === "loading" && <p>loading comments</p>}
                {comments.status === "error" && <p className="error">{`comments error: ${comments.message}`}</p>}
                <ul>
                  {comments.status === "ok" &&
                    comments.data.map((c, i) => (
                      <li key={`c${i}`} data-testid="comment">{`${c.author}: ${c.text}`}</li>
                    ))}
                  {posts.map(p => (
                    <li key={`p${p.id}`} data-testid="comment">
                      {`${p.author}: ${p.text}${p.sending ? " (sending…)" : ""}`}
                    </li>
                  ))}
                </ul>
              </div>
              <form
                className="toolbar"
                onSubmit={e => {
                  e.preventDefault();
                  postComment();
                }}
              >
                <input
                  data-testid="comment-input"
                  aria-label="Comment"
                  value={commentInput}
                  onChange={e => setCommentInput(e.target.value)}
                />
                <button type="submit" data-testid="post">
                  post
                </button>
              </form>
              {currentErrors?.post !== undefined && (
                <p className="error" role="alert">{`post error: ${currentErrors.post}`}</p>
              )}
            </section>

            {detailIssue && related && (
              <section>
                <h3>Related help</h3>
                <div data-testid="related">
                  {related.status === "loading" && <p>finding related help</p>}
                  {related.status === "error" && (
                    <p className="error">{`related help failed: ${related.message}`}</p>
                  )}
                  {related.status === "ok" &&
                    (related.hits.length === 0 ? (
                      <p>no related help</p>
                    ) : (
                      <ul>
                        {related.hits.slice(0, 3).map(hit => (
                          <li key={hit.id}>
                            <button
                              type="button"
                              data-testid="related-hit"
                              onClick={() =>
                                openHelp({ query: related.title, hits: related.hits, selected: hit.id })
                              }
                            >
                              {hit.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
