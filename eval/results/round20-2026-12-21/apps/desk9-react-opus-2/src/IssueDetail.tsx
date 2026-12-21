import { useEffect, useState } from "react";
import {
  addComment,
  addLabel,
  fetchComments,
  fetchIssue,
  fetchLabels,
  removeLabel,
  search,
  type Comment,
  type Hit,
  type IssueDetail as Detail,
} from "./api";
import { applyToTitle, type Op } from "./ops";
import { errorMessage, nextSeq, type Result } from "./util";

type OnError = (message: string) => void;
export type IssueActions = {
  assign(id: number, onError: OnError): void;
  rename(id: number, title: string, onError: OnError): void;
  close(id: number, onError: OnError): void;
};

type Props = {
  id: number;
  user: string;
  ops: Op[];
  actions: IssueActions;
  onOpenHelp: (query: string, hits: Hit[], hit: Hit) => void;
};

type Post = { seq: number; author: string; text: string; sent: boolean };
type LabelOp = { seq: number; kind: "add" | "remove"; label: string };
type Labels = { seq: number; labels: string[] };
type Related = { q: string; result: Result<Hit[]> };

function applyLabels(base: string[], ops: LabelOp[]): string[] {
  let labels = base;
  for (const op of ops) {
    if (op.kind === "add") {
      if (!labels.includes(op.label)) labels = [...labels, op.label];
    } else {
      labels = labels.filter(l => l !== op.label);
    }
  }
  return labels;
}

/** The detail of one selected issue. It is keyed by the selection, so selecting another issue starts it afresh. */
export default function IssueDetail({ id, user, ops, actions, onOpenHelp }: Props) {
  const [req, setReq] = useState(() => nextSeq());
  const [detail, setDetail] = useState<{ req: number; result: Result<Detail | null> } | null>(null);
  const [comments, setComments] = useState<Result<Comment[]> | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [labels, setLabels] = useState<Labels | null>(null);
  const [labelsError, setLabelsError] = useState<string | null>(null);
  const [labelOps, setLabelOps] = useState<LabelOp[]>([]);
  const [related, setRelated] = useState<Related | null>(null);

  const [titleInput, setTitleInput] = useState("");
  const [commentInput, setCommentInput] = useState("");
  const [labelInput, setLabelInput] = useState("");

  const [assignError, setAssignError] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);
  const [postError, setPostError] = useState<string | null>(null);
  const [labelError, setLabelError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchIssue(id).then(
      data => { if (live) setDetail({ req, result: { ok: true, data } }); },
      (e: unknown) => { if (live) setDetail({ req, result: { ok: false, message: errorMessage(e) } }); },
    );
    return () => { live = false; };
  }, [id, req]);

  useEffect(() => {
    let live = true;
    fetchComments(id).then(
      data => { if (live) setComments({ ok: true, data }); },
      (e: unknown) => { if (live) setComments({ ok: false, message: errorMessage(e) }); },
    );
    return () => { live = false; };
  }, [id]);

  useEffect(() => {
    let live = true;
    const seq = nextSeq();
    fetchLabels(id).then(
      data => { if (live) setLabels(cur => (cur && cur.seq > seq ? cur : { seq, labels: data })); },
      (e: unknown) => { if (live) setLabelsError(errorMessage(e)); },
    );
    return () => { live = false; };
  }, [id]);

  const current = detail && detail.req === req ? detail.result : null;
  const issue = current && current.ok ? current.data : null;
  const fetchedTitle = issue ? issue.title : null;

  useEffect(() => {
    if (fetchedTitle === null) return;
    let live = true;
    search(fetchedTitle).then(
      hits => { if (live) setRelated({ q: fetchedTitle, result: { ok: true, data: hits } }); },
      (e: unknown) => { if (live) setRelated({ q: fetchedTitle, result: { ok: false, message: errorMessage(e) } }); },
    );
    return () => { live = false; };
  }, [fetchedTitle]);

  const shownLabels = labels ? applyLabels(labels.labels, labelOps) : null;

  const doAssign = () => {
    setAssignError(null);
    actions.assign(id, m => setAssignError(m));
  };
  const doRename = () => {
    const title = titleInput.trim();
    if (title === "") return;
    setRenameError(null);
    actions.rename(id, title, m => setRenameError(m));
  };
  const doClose = () => {
    setCloseError(null);
    actions.close(id, m => setCloseError(m));
  };
  const doPost = () => {
    const text = commentInput;
    if (text.trim() === "") return;
    const seq = nextSeq();
    const author = user;
    setPostError(null);
    setCommentInput("");
    setPosts(ps => [...ps, { seq, author, text, sent: false }]);
    addComment(id, author, text).then(
      c => setPosts(ps => ps.map(p => (p.seq === seq ? { ...p, author: c.author, text: c.text, sent: true } : p))),
      (e: unknown) => {
        setPosts(ps => ps.filter(p => p.seq !== seq));
        setPostError(errorMessage(e));
      },
    );
  };
  const changeLabel = (kind: "add" | "remove", label: string) => {
    const seq = nextSeq();
    setLabelError(null);
    setLabelOps(os => [...os, { seq, kind, label }]);
    (kind === "add" ? addLabel(id, label) : removeLabel(id, label)).then(
      answer => {
        setLabels(cur => (cur && cur.seq > seq ? cur : { seq, labels: answer }));
        setLabelOps(os => os.filter(o => o.seq !== seq));
      },
      (e: unknown) => {
        setLabelOps(os => os.filter(o => o.seq !== seq));
        setLabelError(errorMessage(e));
      },
    );
  };
  const doAddLabel = () => {
    const label = labelInput.trim();
    if (label === "" || !shownLabels || shownLabels.includes(label)) return;
    setLabelInput("");
    changeLabel("add", label);
  };

  let head: React.ReactNode;
  if (current === null) head = <p className="muted">loading #{id}</p>;
  else if (!current.ok) head = <p className="error">detail error: {current.message}</p>;
  else if (current.data === null) head = <p className="error">detail error: issue #{id} not found</p>;
  else
    head = (
      <>
        <h2>
          #{id} {applyToTitle(id, current.data.title, req, ops)}
        </h2>
        <p className="body">{current.data.body}</p>
      </>
    );

  let relatedBody: React.ReactNode = null;
  if (fetchedTitle !== null) {
    if (!related || related.q !== fetchedTitle) relatedBody = <p className="muted">finding related help</p>;
    else if (!related.result.ok) relatedBody = <p className="error">related help failed: {related.result.message}</p>;
    else if (related.result.data.length === 0) relatedBody = <p className="muted">no related help</p>;
    else {
      const hits = related.result.data;
      relatedBody = (
        <ul>
          {hits.slice(0, 3).map(hit => (
            <li key={hit.id}>
              <button data-testid="related-hit" className="link" onClick={() => onOpenHelp(fetchedTitle, hits, hit)}>
                {hit.name}
              </button>
            </li>
          ))}
        </ul>
      );
    }
  }

  return (
    <article>
      {head}
      <button data-testid="retry" onClick={() => setReq(nextSeq())}>retry</button>

      <div className="actions">
        <button data-testid="assign" onClick={doAssign}>assign to {user}</button>
        {assignError !== null && <p data-testid="assign-error" className="error" role="alert">{assignError}</p>}
      </div>

      <form
        className="actions"
        onSubmit={e => {
          e.preventDefault();
          doRename();
        }}
      >
        <label>
          New title <input data-testid="title-input" value={titleInput} onChange={e => setTitleInput(e.target.value)} />
        </label>{" "}
        <button type="submit" data-testid="rename">rename</button>
        {renameError !== null && <p data-testid="rename-error" className="error" role="alert">rename error: {renameError}</p>}
      </form>

      <div className="actions">
        <button data-testid="close" onClick={doClose}>close</button>
        {closeError !== null && <p data-testid="close-error" className="error" role="alert">close error: {closeError}</p>}
      </div>

      {fetchedTitle !== null && (
        <section data-testid="related" className="related">
          <h3>Related help</h3>
          {relatedBody}
        </section>
      )}

      <section className="comments-block">
        <h3>Comments</h3>
        <div data-testid="comments">
          {comments === null ? (
            <p className="muted">loading comments</p>
          ) : !comments.ok ? (
            <p className="error">comments error: {comments.message}</p>
          ) : null}
          <ul>
            {comments?.ok &&
              comments.data.map((c, i) => (
                <li key={`c${i}`} data-testid="comment">
                  {c.author}: {c.text}
                </li>
              ))}
            {posts.map(p => (
              <li key={`p${p.seq}`} data-testid="comment" className={p.sent ? undefined : "muted"}>
                {p.author}: {p.text}
                {p.sent ? "" : " (sending…)"}
              </li>
            ))}
          </ul>
        </div>
        <form
          onSubmit={e => {
            e.preventDefault();
            doPost();
          }}
        >
          <label>
            Comment <input data-testid="comment-input" value={commentInput} onChange={e => setCommentInput(e.target.value)} />
          </label>{" "}
          <button type="submit" data-testid="post">post</button>
          {postError !== null && <p data-testid="post-error" className="error" role="alert">post error: {postError}</p>}
        </form>
      </section>

      <section className="labels-block">
        <h3>Labels</h3>
        <div data-testid="labels">
          {shownLabels === null ? (
            labelsError !== null ? (
              <p className="error">labels error: {labelsError}</p>
            ) : (
              <p className="muted">loading labels</p>
            )
          ) : (
            <ul className="labels">
              {shownLabels.map(label => (
                <li key={label}>
                  <span data-testid="label" className="label">{label}</span>{" "}
                  <button data-testid="remove-label" onClick={() => changeLabel("remove", label)}>
                    remove {label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <form
          onSubmit={e => {
            e.preventDefault();
            doAddLabel();
          }}
        >
          <label>
            Label <input data-testid="label-input" value={labelInput} onChange={e => setLabelInput(e.target.value)} />
          </label>{" "}
          <button type="submit" data-testid="add-label">add label</button>
          {labelError !== null && <p data-testid="label-error" className="error" role="alert">label error: {labelError}</p>}
        </form>
      </section>
    </article>
  );
}
