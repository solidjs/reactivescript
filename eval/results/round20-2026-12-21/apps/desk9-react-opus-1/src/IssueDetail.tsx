import { useState } from "react";
import * as api from "./api.js";
import { errMsg, nextTick, useAsync } from "./async";
import { applyTitle, type IssueOp, type RunOp } from "./issueOps";
import type { HelpInit } from "./HelpPage";

type PendingPost = { seq: number; author: string; text: string; sending: boolean };
type LabelOp = { seq: number; kind: "add" | "remove"; label: string };

function applyLabelOps(labels: string[], ops: LabelOp[]): string[] {
  let out = labels;
  for (const op of ops) {
    if (op.kind === "add") {
      if (!out.includes(op.label)) out = [...out, op.label];
    } else {
      out = out.filter(l => l !== op.label);
    }
  }
  return out;
}

export function IssueDetail({
  id,
  user,
  ops,
  runOp,
  onOpenHelp,
}: {
  id: number;
  user: string;
  ops: IssueOp[];
  runOp: RunOp;
  onOpenHelp: (init: HelpInit) => void;
}) {
  const [nonce, setNonce] = useState(0);
  const detail = useAsync(api.fetchIssue, id, nonce);

  const [titleInput, setTitleInput] = useState("");
  const [commentInput, setCommentInput] = useState("");
  const [labelInput, setLabelInput] = useState("");

  const [assignError, setAssignError] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);
  const [postError, setPostError] = useState<string | null>(null);
  const [labelError, setLabelError] = useState<string | null>(null);

  // Comments
  const comments = useAsync(api.fetchComments, id);
  const [posts, setPosts] = useState<PendingPost[]>([]);

  // Labels
  const labelsQ = useAsync(api.fetchLabels, id);
  const [labelAnswer, setLabelAnswer] = useState<{ labels: string[]; tick: number } | null>(null);
  const [labelOps, setLabelOps] = useState<LabelOp[]>([]);
  let labels: string[] | null = null;
  if (labelsQ !== null && labelsQ.status === "ok") {
    const base = labelAnswer !== null && labelAnswer.tick > labelsQ.tick ? labelAnswer.labels : labelsQ.data;
    labels = applyLabelOps(base, labelOps);
  }

  // Related help
  const issue = detail !== null && detail.status === "ok" ? detail.data : null;
  const related = useAsync(api.search, issue !== null ? issue.title : null);

  const userOk = user.trim() !== "";

  const doAssign = () => {
    if (!userOk) return;
    setAssignError(null);
    runOp(id, "assign", user).catch((e: unknown) => setAssignError(errMsg(e)));
  };

  const doRename = () => {
    const title = titleInput.trim();
    if (title === "") return;
    setRenameError(null);
    runOp(id, "rename", title).catch((e: unknown) => setRenameError(errMsg(e)));
  };

  const doClose = () => {
    setCloseError(null);
    runOp(id, "close", "").catch((e: unknown) => setCloseError(errMsg(e)));
  };

  const doPost = () => {
    const text = commentInput.trim();
    if (text === "" || !userOk) return;
    const author = user;
    const seq = nextTick();
    setPostError(null);
    setCommentInput("");
    setPosts(p => [...p, { seq, author, text, sending: true }]);
    api.addComment(id, author, text).then(
      c => setPosts(p => p.map(x => (x.seq === seq ? { ...x, author: c.author, text: c.text, sending: false } : x))),
      (e: unknown) => {
        setPosts(p => p.filter(x => x.seq !== seq));
        setPostError(errMsg(e));
      },
    );
  };

  const changeLabel = (kind: "add" | "remove", label: string) => {
    const seq = nextTick();
    setLabelError(null);
    setLabelOps(o => [...o, { seq, kind, label }]);
    const call = kind === "add" ? api.addLabel(id, label) : api.removeLabel(id, label);
    call.then(
      answer => {
        setLabelAnswer(a => (a === null || seq > a.tick ? { labels: answer, tick: seq } : a));
        setLabelOps(o => o.filter(x => x.seq !== seq));
      },
      (e: unknown) => {
        setLabelOps(o => o.filter(x => x.seq !== seq));
        setLabelError(errMsg(e));
      },
    );
  };

  const doAddLabel = () => {
    const label = labelInput.trim();
    if (label === "" || labels === null) return;
    if (labels.includes(label)) return;
    setLabelInput("");
    changeLabel("add", label);
  };

  return (
    <div className="issue-detail">
      <div className="heading">
        {detail === null || detail.status === "loading" ? (
          <p>loading #{id}</p>
        ) : detail.status === "error" ? (
          <p className="error">detail error: {detail.error}</p>
        ) : issue === null ? (
          <p className="error">detail error: issue #{id} not found</p>
        ) : (
          <>
            <h2>{`#${id} ${applyTitle(id, issue.title, detail.tick, ops)}`}</h2>
            <p className="body">{issue.body}</p>
          </>
        )}
        <button data-testid="retry" onClick={() => setNonce(n => n + 1)}>
          retry
        </button>
      </div>

      <div className="actions">
        <button data-testid="assign" onClick={doAssign} disabled={!userOk}>
          {`assign to ${user}`}
        </button>{" "}
        <button data-testid="close" onClick={doClose}>
          close
        </button>
        {assignError !== null && (
          <p className="error" role="alert">
            assign error: {assignError}
          </p>
        )}
        {closeError !== null && (
          <p className="error" role="alert">
            close error: {closeError}
          </p>
        )}
      </div>

      <form
        className="rename"
        onSubmit={e => {
          e.preventDefault();
          doRename();
        }}
      >
        <input
          data-testid="title-input"
          aria-label="New title"
          value={titleInput}
          onChange={e => setTitleInput(e.target.value)}
        />{" "}
        <button data-testid="rename" type="submit">
          rename
        </button>
        {renameError !== null && (
          <p className="error" role="alert">
            rename error: {renameError}
          </p>
        )}
      </form>

      <section data-testid="labels" className="labels" aria-label="Labels">
        {labelsQ === null || labelsQ.status === "loading" ? (
          <p>loading labels</p>
        ) : labelsQ.status === "error" ? (
          <p className="error">labels error: {labelsQ.error}</p>
        ) : (
          <ul>
            {labels?.map(label => (
              <li key={label}>
                <span data-testid="label" className="label">
                  {label}
                </span>{" "}
                <button data-testid="remove-label" onClick={() => changeLabel("remove", label)}>
                  {`remove ${label}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <form
        className="add-label"
        onSubmit={e => {
          e.preventDefault();
          doAddLabel();
        }}
      >
        <input
          data-testid="label-input"
          aria-label="New label"
          value={labelInput}
          onChange={e => setLabelInput(e.target.value)}
        />{" "}
        <button data-testid="add-label" type="submit">
          add label
        </button>
        {labelError !== null && (
          <p className="error" role="alert">
            label error: {labelError}
          </p>
        )}
      </form>

      <section data-testid="comments" className="comments" aria-label="Comments">
        {comments === null || comments.status === "loading" ? (
          <p>loading comments</p>
        ) : comments.status === "error" ? (
          <p className="error">comments error: {comments.error}</p>
        ) : null}
        <ul>
          {comments !== null &&
            comments.status === "ok" &&
            comments.data.map((c, i) => <li key={`c${i}`} data-testid="comment">{`${c.author}: ${c.text}`}</li>)}
          {posts.map(p => (
            <li key={`p${p.seq}`} data-testid="comment" className={p.sending ? "sending" : undefined}>
              {p.sending ? `${p.author}: ${p.text} (sending…)` : `${p.author}: ${p.text}`}
            </li>
          ))}
        </ul>
      </section>
      <form
        className="post"
        onSubmit={e => {
          e.preventDefault();
          doPost();
        }}
      >
        <input
          data-testid="comment-input"
          aria-label="Comment"
          value={commentInput}
          onChange={e => setCommentInput(e.target.value)}
        />{" "}
        <button data-testid="post" type="submit" disabled={!userOk}>
          post
        </button>
        {postError !== null && (
          <p className="error" role="alert">
            post error: {postError}
          </p>
        )}
      </form>

      {issue !== null && (
        <section data-testid="related" className="related" aria-label="Related help">
          {related === null || related.status === "loading" ? (
            <p>finding related help</p>
          ) : related.status === "error" ? (
            <p className="error">related help failed: {related.error}</p>
          ) : related.data.length === 0 ? (
            <p>no related help</p>
          ) : (
            <ul>
              {related.data.slice(0, 3).map(hit => (
                <li key={hit.id}>
                  <button
                    data-testid="related-hit"
                    onClick={() => onOpenHelp({ query: issue.title, hits: related.data, selected: hit.id })}
                  >
                    {hit.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
