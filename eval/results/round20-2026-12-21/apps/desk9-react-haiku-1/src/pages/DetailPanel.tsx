import { useEffect, useRef, useState } from "react";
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
  type IssueDetail,
} from "../api";
import { errorMessage, fail, ok, type Loaded } from "../util";
import type { HelpSeed } from "./HelpPage";

type Errors = { assign?: string; rename?: string; close?: string; post?: string; label?: string };

type Posted = { key: number; author: string; text: string; sending: boolean };

type Props = {
  id: number;
  user: string;
  /** the title as this page has changed it, if it has */
  patchedTitle: string | undefined;
  /** the title and assignee the list shows for this issue */
  listTitle: string | undefined;
  listAssignee: string | null | undefined;
  onAssign: (id: number, who: string, previous: string | null) => Promise<void>;
  onRename: (id: number, title: string, previous: string) => Promise<void>;
  onClose: (id: number) => Promise<void>;
  onOpenHelp: (seed: HelpSeed) => void;
};

/** One issue's detail, with its comments, labels and related help. Remounted for each issue selected. */
export function DetailPanel(props: Props) {
  const { id, user } = props;

  const [attempt, setAttempt] = useState(0);
  const [detailRes, setDetailRes] = useState<{ attempt: number; result: Loaded<IssueDetail | null> } | null>(null);
  const [commentsRes, setCommentsRes] = useState<Loaded<Comment[]> | null>(null);
  const [labelsRes, setLabelsRes] = useState<Loaded<string[]> | null>(null);
  const [rel, setRel] = useState<{ title: string; result: Loaded<Hit[]> } | null>(null);
  const [posted, setPosted] = useState<Posted[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [titleInput, setTitleInput] = useState("");
  const [commentInput, setCommentInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const nextKey = useRef(0);

  useEffect(() => {
    let live = true;
    fetchIssue(id).then(
      value => {
        if (live) setDetailRes({ attempt, result: ok(value) });
      },
      e => {
        if (live) setDetailRes({ attempt, result: fail(errorMessage(e)) });
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  useEffect(() => {
    let live = true;
    fetchComments(id).then(
      value => {
        if (live) setCommentsRes(ok(value));
      },
      e => {
        if (live) setCommentsRes(fail(errorMessage(e)));
      },
    );
    return () => {
      live = false;
    };
  }, [id]);

  useEffect(() => {
    let live = true;
    fetchLabels(id).then(
      value => {
        if (live) setLabelsRes(ok(value));
      },
      e => {
        if (live) setLabelsRes(fail(errorMessage(e)));
      },
    );
    return () => {
      live = false;
    };
  }, [id]);

  const detail = detailRes !== null && detailRes.attempt === attempt ? detailRes.result : null;
  const issue = detail !== null && detail.ok ? detail.value : null;
  const title = issue?.title;

  useEffect(() => {
    if (title === undefined) return;
    let live = true;
    search(title).then(
      hits => {
        if (live) setRel({ title, result: ok(hits) });
      },
      e => {
        if (live) setRel({ title, result: fail(errorMessage(e)) });
      },
    );
    return () => {
      live = false;
    };
  }, [title]);

  const relResult = rel !== null && issue !== null && rel.title === issue.title ? rel.result : null;
  const labels = labelsRes !== null && labelsRes.ok ? labelsRes.value : null;
  const shownTitle = props.patchedTitle ?? issue?.title;

  function setError(kind: keyof Errors, message: string | undefined) {
    setErrors(prev => ({ ...prev, [kind]: message }));
  }

  function assignMe() {
    setError("assign", undefined);
    props.onAssign(id, user, props.listAssignee ?? null).catch(e => setError("assign", errorMessage(e)));
  }

  function rename() {
    const next = titleInput.trim();
    if (next === "") return;
    setError("rename", undefined);
    const previous = props.patchedTitle ?? issue?.title ?? props.listTitle ?? "";
    props.onRename(id, next, previous).catch(e => setError("rename", errorMessage(e)));
  }

  function close() {
    setError("close", undefined);
    props.onClose(id).catch(e => setError("close", errorMessage(e)));
  }

  function post() {
    const text = commentInput.trim();
    if (text === "") return;
    const key = ++nextKey.current;
    const author = user;
    setCommentInput("");
    setError("post", undefined);
    setPosted(prev => [...prev, { key, author, text, sending: true }]);
    addComment(id, author, text).then(
      c =>
        setPosted(prev =>
          prev.map(p => (p.key === key ? { key, author: c.author, text: c.text, sending: false } : p)),
        ),
      e => {
        setPosted(prev => prev.filter(p => p.key !== key));
        setError("post", errorMessage(e));
      },
    );
  }

  function addNewLabel() {
    const label = labelInput.trim();
    if (label === "" || labels === null || labels.includes(label)) return;
    setLabelInput("");
    setError("label", undefined);
    setLabelsRes(prev => (prev !== null && prev.ok ? ok([...prev.value, label]) : prev));
    addLabel(id, label).then(
      value => setLabelsRes(ok(value)),
      e => {
        setLabelsRes(prev => (prev !== null && prev.ok ? ok(prev.value.filter(l => l !== label)) : prev));
        setError("label", errorMessage(e));
      },
    );
  }

  function removeOne(label: string) {
    if (labels === null) return;
    const index = labels.indexOf(label);
    setError("label", undefined);
    setLabelsRes(prev => (prev !== null && prev.ok ? ok(prev.value.filter(l => l !== label)) : prev));
    removeLabel(id, label).then(
      value => setLabelsRes(ok(value)),
      e => {
        setLabelsRes(prev => {
          if (prev === null || !prev.ok || prev.value.includes(label)) return prev;
          const next = [...prev.value];
          next.splice(index, 0, label);
          return ok(next);
        });
        setError("label", errorMessage(e));
      },
    );
  }

  return (
    <div className="detail-panel">
      <button type="button" data-testid="retry" onClick={() => setAttempt(a => a + 1)}>
        retry
      </button>

      {detail === null && <p>{`loading #${id}`}</p>}
      {detail !== null && !detail.ok && <p>{`detail error: ${detail.error}`}</p>}
      {detail !== null && detail.ok && detail.value === null && <p>{`detail error: issue #${id} not found`}</p>}
      {issue !== null && (
        <>
          <h2>{`#${issue.id} ${shownTitle}`}</h2>
          <p>{issue.body}</p>
        </>
      )}

      <div className="actions">
        <button type="button" data-testid="assign" onClick={assignMe}>
          {`assign to ${user}`}
        </button>
        {errors.assign && <p role="alert" data-testid="assign-error">{errors.assign}</p>}

        <div>
          <input data-testid="title-input" value={titleInput} onChange={e => setTitleInput(e.target.value)} />
          <button type="button" data-testid="rename" onClick={rename}>
            rename
          </button>
          {errors.rename && <p role="alert">{`rename error: ${errors.rename}`}</p>}
        </div>

        <button type="button" data-testid="close" onClick={close}>
          close
        </button>
        {errors.close && <p role="alert">{`close error: ${errors.close}`}</p>}
      </div>

      <section>
        <h3>Comments</h3>
        <div data-testid="comments">
          {commentsRes === null && "loading comments"}
          {commentsRes !== null && !commentsRes.ok && `comments error: ${commentsRes.error}`}
          <ul>
            {commentsRes !== null && commentsRes.ok &&
              commentsRes.value.map((c, i) => (
                <li key={`c${i}`} data-testid="comment">{`${c.author}: ${c.text}`}</li>
              ))}
            {posted.map(p => (
              <li key={`p${p.key}`} data-testid="comment">
                {`${p.author}: ${p.text}${p.sending ? " (sending…)" : ""}`}
              </li>
            ))}
          </ul>
        </div>
        <input data-testid="comment-input" value={commentInput} onChange={e => setCommentInput(e.target.value)} />
        <button type="button" data-testid="post" onClick={post}>
          post
        </button>
        {errors.post && <p role="alert">{`post error: ${errors.post}`}</p>}
      </section>

      <section>
        <h3>Labels</h3>
        <div data-testid="labels">
          {labelsRes === null && "loading labels"}
          {labelsRes !== null && !labelsRes.ok && `labels error: ${labelsRes.error}`}
          {labels !== null && (
            <ul>
              {labels.map(l => (
                <li key={l}>
                  <span data-testid="label">{l}</span>{" "}
                  <button type="button" data-testid="remove-label" onClick={() => removeOne(l)}>
                    {`remove ${l}`}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <input data-testid="label-input" value={labelInput} onChange={e => setLabelInput(e.target.value)} />
        <button type="button" data-testid="add-label" onClick={addNewLabel}>
          add label
        </button>
        {errors.label && <p role="alert">{`label error: ${errors.label}`}</p>}
      </section>

      {issue !== null && (
        <section data-testid="related">
          {relResult === null && "finding related help"}
          {relResult !== null && !relResult.ok && `related help failed: ${relResult.error}`}
          {relResult !== null && relResult.ok && relResult.value.length === 0 && "no related help"}
          {relResult !== null &&
            relResult.ok &&
            relResult.value.slice(0, 3).map(h => (
              <button
                key={h.id}
                type="button"
                data-testid="related-hit"
                onClick={() => props.onOpenHelp({ query: shownTitle ?? issue.title, id: h.id })}
              >
                {h.name}
              </button>
            ))}
        </section>
      )}
    </div>
  );
}
