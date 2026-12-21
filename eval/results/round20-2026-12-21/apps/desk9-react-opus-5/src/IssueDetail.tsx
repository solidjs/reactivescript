import { useEffect, useState, useSyncExternalStore } from "react";
import * as api from "./api";
import type { Comment, Hit, IssueDetail as Detail } from "./api";
import { overlayTitle } from "./issueStore";
import type { Based, IssueStore } from "./issueStore";
import { errorMessage, nextTick } from "./util";
import type { HelpInit } from "./HelpPage";

type DetailResult =
  | { attempt: number; status: "ok"; base: Based<Detail> }
  | { attempt: number; status: "missing" }
  | { attempt: number; status: "error"; error: string };

type CommentsBase = { status: "loading" } | { status: "ok"; comments: Comment[] } | { status: "error"; error: string };
type Post = { seq: number; author: string; text: string; sending: boolean };

type LabelsBase =
  | { status: "loading"; version: number }
  | { status: "ok"; labels: string[]; version: number }
  | { status: "error"; error: string; version: number };
type LabelOp = { seq: number; kind: "add" | "remove"; label: string };

type Related = { title: string; status: "ok"; hits: Hit[] } | { title: string; status: "error"; error: string };

type Props = { id: number; user: string; store: IssueStore; onOpenHelp: (init: HelpInit) => void };

export default function IssueDetail({ id, user, store, onOpenHelp }: Props) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);

  // The issue itself
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<DetailResult | null>(null);
  useEffect(() => {
    let live = true;
    const tick = nextTick();
    api.fetchIssue(id).then(
      data => {
        if (!live) return;
        setResult(data ? { attempt, status: "ok", base: { data, tick } } : { attempt, status: "missing" });
      },
      (e: unknown) => {
        if (live) setResult({ attempt, status: "error", error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);
  const current = result && result.attempt === attempt ? result : null;
  const title = current?.status === "ok" ? overlayTitle(id, current.base, snap.ops) : null;

  // Actions on the issue
  const [assignError, setAssignError] = useState<string | null>(null);
  const [titleInput, setTitleInput] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);

  const doAssign = () => {
    if (user.trim() === "") return;
    setAssignError(null);
    store.assign(id, user).catch((e: unknown) => setAssignError(errorMessage(e)));
  };
  const doRename = () => {
    const t = titleInput.trim();
    if (t === "") return;
    setRenameError(null);
    setTitleInput("");
    store.rename(id, t).catch((e: unknown) => setRenameError(errorMessage(e)));
  };
  const doClose = () => {
    setCloseError(null);
    store.close(id).catch((e: unknown) => setCloseError(errorMessage(e)));
  };

  // Comments
  const [commentsBase, setCommentsBase] = useState<CommentsBase>({ status: "loading" });
  const [posts, setPosts] = useState<Post[]>([]);
  const [commentInput, setCommentInput] = useState("");
  const [postError, setPostError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.fetchComments(id).then(
      comments => {
        if (live) setCommentsBase({ status: "ok", comments });
      },
      (e: unknown) => {
        if (live) setCommentsBase({ status: "error", error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [id]);
  const doPost = () => {
    const text = commentInput.trim();
    if (text === "") return;
    const author = user;
    const seq = nextTick();
    setPostError(null);
    setCommentInput("");
    setPosts(ps => [...ps, { seq, author, text, sending: true }]);
    api.addComment(id, author, text).then(
      c => setPosts(ps => ps.map(p => (p.seq === seq ? { seq, author: c.author, text: c.text, sending: false } : p))),
      (e: unknown) => {
        setPosts(ps => ps.filter(p => p.seq !== seq));
        setPostError(errorMessage(e));
      },
    );
  };

  // Labels
  const [labelsBase, setLabelsBase] = useState<LabelsBase>({ status: "loading", version: 0 });
  const [labelOps, setLabelOps] = useState<LabelOp[]>([]);
  const [labelInput, setLabelInput] = useState("");
  const [labelError, setLabelError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const tick = nextTick();
    api.fetchLabels(id).then(
      labels => {
        if (live) setLabelsBase(b => (tick > b.version ? { status: "ok", labels, version: tick } : b));
      },
      (e: unknown) => {
        if (live) setLabelsBase(b => (b.status === "loading" ? { status: "error", error: errorMessage(e), version: b.version } : b));
      },
    );
    return () => {
      live = false;
    };
  }, [id]);
  let labels = labelsBase.status === "ok" ? labelsBase.labels : [];
  for (const op of labelOps) {
    labels = op.kind === "add" ? (labels.includes(op.label) ? labels : [...labels, op.label]) : labels.filter(l => l !== op.label);
  }
  const changeLabel = (kind: LabelOp["kind"], label: string) => {
    const seq = nextTick();
    setLabelError(null);
    setLabelOps(ops => [...ops, { seq, kind, label }]);
    (kind === "add" ? api.addLabel(id, label) : api.removeLabel(id, label)).then(
      answer => {
        setLabelsBase(b => (seq > b.version ? { status: "ok", labels: answer, version: seq } : b));
        setLabelOps(ops => ops.filter(o => o.seq !== seq));
      },
      (e: unknown) => {
        setLabelOps(ops => ops.filter(o => o.seq !== seq));
        setLabelError(errorMessage(e));
      },
    );
  };
  const doAddLabel = () => {
    const label = labelInput.trim();
    if (label === "" || labels.includes(label)) return;
    setLabelInput("");
    changeLabel("add", label);
  };

  // Related help
  const [related, setRelated] = useState<Related | null>(null);
  useEffect(() => {
    if (title === null) return;
    let live = true;
    api.search(title).then(
      hits => {
        if (live) setRelated({ title, status: "ok", hits });
      },
      (e: unknown) => {
        if (live) setRelated({ title, status: "error", error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [title]);
  const currentRelated = related && related.title === title ? related : null;

  return (
    <div className="issue-detail">
      {!current && <p>loading #{id}</p>}
      {current?.status === "missing" && <p className="error">detail error: issue #{id} not found</p>}
      {current?.status === "error" && <p className="error">detail error: {current.error}</p>}
      {current?.status === "ok" && (
        <>
          <h2>
            #{id} {title}
          </h2>
          <p className="body">{current.base.data.body}</p>
        </>
      )}
      <div className="actions">
        <button data-testid="retry" onClick={() => setAttempt(n => n + 1)}>
          retry
        </button>
        <button data-testid="assign" onClick={doAssign}>
          assign to {user}
        </button>
        <button data-testid="close" onClick={doClose}>
          close
        </button>
      </div>
      {assignError !== null && <p className="error" role="alert">{assignError}</p>}
      {closeError !== null && <p className="error" role="alert">close error: {closeError}</p>}
      <form
        className="inline"
        onSubmit={e => {
          e.preventDefault();
          doRename();
        }}
      >
        <input data-testid="title-input" aria-label="New title" value={titleInput} onChange={e => setTitleInput(e.target.value)} />
        <button data-testid="rename" type="submit">
          rename
        </button>
      </form>
      {renameError !== null && <p className="error" role="alert">rename error: {renameError}</p>}

      <h3>Labels</h3>
      <div data-testid="labels" className="labels">
        {labelsBase.status === "loading" && <p>loading labels</p>}
        {labelsBase.status === "error" && <p className="error">labels error: {labelsBase.error}</p>}
        {labels.map(label => (
          <span key={label} className="label-chip">
            <span data-testid="label">{label}</span>{" "}
            <button data-testid="remove-label" onClick={() => changeLabel("remove", label)}>
              remove {label}
            </button>
          </span>
        ))}
      </div>
      <form
        className="inline"
        onSubmit={e => {
          e.preventDefault();
          doAddLabel();
        }}
      >
        <input data-testid="label-input" aria-label="New label" value={labelInput} onChange={e => setLabelInput(e.target.value)} />
        <button data-testid="add-label" type="submit">
          add label
        </button>
      </form>
      {labelError !== null && <p className="error" role="alert">label error: {labelError}</p>}

      <h3>Comments</h3>
      <div data-testid="comments" className="comments">
        {commentsBase.status === "loading" && <p>loading comments</p>}
        {commentsBase.status === "error" && <p className="error">comments error: {commentsBase.error}</p>}
        <ul>
          {commentsBase.status === "ok" &&
            commentsBase.comments.map((c, i) => (
              <li key={`c${i}`} data-testid="comment">
                {c.author}: {c.text}
              </li>
            ))}
          {posts.map(p => (
            <li key={`p${p.seq}`} data-testid="comment">
              {p.author}: {p.text}
              {p.sending ? " (sending…)" : ""}
            </li>
          ))}
        </ul>
      </div>
      <form
        className="inline"
        onSubmit={e => {
          e.preventDefault();
          doPost();
        }}
      >
        <input data-testid="comment-input" aria-label="Comment" value={commentInput} onChange={e => setCommentInput(e.target.value)} />
        <button data-testid="post" type="submit">
          post
        </button>
      </form>
      {postError !== null && <p className="error" role="alert">post error: {postError}</p>}

      {title !== null && (
        <>
          <h3>Related help</h3>
          <div data-testid="related" className="related">
            {!currentRelated && <p>finding related help</p>}
            {currentRelated?.status === "error" && <p className="error">related help failed: {currentRelated.error}</p>}
            {currentRelated?.status === "ok" &&
              (currentRelated.hits.length === 0 ? (
                <p>no related help</p>
              ) : (
                currentRelated.hits.slice(0, 3).map(hit => (
                  <button
                    key={hit.id}
                    data-testid="related-hit"
                    onClick={() => onOpenHelp({ query: currentRelated.title, hits: currentRelated.hits, selected: hit.id })}
                  >
                    {hit.name}
                  </button>
                ))
              ))}
          </div>
        </>
      )}
    </div>
  );
}
