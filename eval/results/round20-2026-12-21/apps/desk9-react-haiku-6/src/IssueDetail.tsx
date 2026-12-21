import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addComment,
  addLabel,
  fetchComments,
  fetchIssue,
  fetchLabels,
  removeLabel,
  search,
} from "./api.js";
import type { Comment } from "./api.js";
import { assignIssue, closeOpenIssue, renameTo } from "./issueActions";
import { insertAt, messageOf } from "./util";
import type { OpenHelp } from "./util";

type Props = {
  id: number;
  user: string;
  onOpenHelp: (help: OpenHelp) => void;
  adjustOpenCount: (delta: number) => void;
};

export function IssueDetail({ id, user, onOpenHelp, adjustOpenCount }: Props) {
  const qc = useQueryClient();
  const issue = useQuery({ queryKey: ["issue", id], queryFn: () => fetchIssue(id) });
  const [titleDraft, setTitleDraft] = useState("");
  const [assignError, setAssignError] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);

  function assignHere() {
    setAssignError(null);
    assignIssue(qc, id, user).catch((error: unknown) => setAssignError(messageOf(error)));
  }

  function renameHere() {
    const title = titleDraft.trim();
    if (!title) return;
    setRenameError(null);
    renameTo(qc, id, title).catch((error: unknown) => setRenameError(messageOf(error)));
  }

  function closeHere() {
    setCloseError(null);
    closeOpenIssue(qc, id, adjustOpenCount).catch((error: unknown) => setCloseError(messageOf(error)));
  }

  const data = issue.data;

  return (
    <section data-testid="detail" aria-label="Detail">
      {issue.isPending && <p>{`loading #${id}`}</p>}
      {issue.isError && <p>{`detail error: ${messageOf(issue.error)}`}</p>}
      {issue.isSuccess && data === null && <p>{`detail error: issue #${id} not found`}</p>}
      <button type="button" data-testid="retry" onClick={() => void issue.refetch()}>
        retry
      </button>

      {issue.isSuccess && data && (
        <>
          <h2>{`#${id} ${data.title}`}</h2>
          <p>{data.body}</p>

          <button type="button" data-testid="assign" onClick={assignHere}>
            {`assign to ${user}`}
          </button>
          {assignError !== null && <p>{`assign error: ${assignError}`}</p>}

          <div>
            <input
              data-testid="title-input"
              aria-label="New title"
              value={titleDraft}
              onChange={e => setTitleDraft(e.target.value)}
            />
            <button type="button" data-testid="rename" onClick={renameHere}>
              rename
            </button>
            {renameError !== null && <p>{`rename error: ${renameError}`}</p>}
          </div>

          <button type="button" data-testid="close" onClick={closeHere}>
            close
          </button>
          {closeError !== null && <p>{`close error: ${closeError}`}</p>}

          <Comments id={id} user={user} />
          <Labels id={id} />
          <Related title={data.title} onOpenHelp={onOpenHelp} />
        </>
      )}
    </section>
  );
}

type Sending = { author: string; text: string };

function Comments({ id, user }: { id: number; user: string }) {
  const comments = useQuery({ queryKey: ["comments", id], queryFn: () => fetchComments(id) });
  const [sent, setSent] = useState<Comment[]>([]);
  const [sending, setSending] = useState<Sending[]>([]);
  const [draft, setDraft] = useState("");
  const [postError, setPostError] = useState<string | null>(null);

  function post() {
    const text = draft.trim();
    if (!text) return;
    const entry: Sending = { author: user, text };
    setPostError(null);
    setDraft("");
    setSending(list => [...list, entry]);
    addComment(id, user, text).then(
      saved => {
        setSending(list => list.filter(item => item !== entry));
        setSent(list => [...list, saved]);
      },
      (error: unknown) => {
        setSending(list => list.filter(item => item !== entry));
        setPostError(messageOf(error));
      },
    );
  }

  return (
    <section data-testid="comments" aria-label="Comments">
      {comments.isPending && <p>loading comments</p>}
      {comments.isError && <p>{`comments error: ${messageOf(comments.error)}`}</p>}
      <ul>
        {[...(comments.data ?? []), ...sent].map((comment, n) => (
          <li key={`c${n}`} data-testid="comment">
            {`${comment.author}: ${comment.text}`}
          </li>
        ))}
        {sending.map((entry, n) => (
          <li key={`s${n}`} data-testid="comment">
            {`${entry.author}: ${entry.text} (sending…)`}
          </li>
        ))}
      </ul>
      <input
        data-testid="comment-input"
        aria-label="Comment"
        value={draft}
        onChange={e => setDraft(e.target.value)}
      />
      <button type="button" data-testid="post" onClick={post}>
        post
      </button>
      {postError !== null && <p>{`post error: ${postError}`}</p>}
    </section>
  );
}

function Labels({ id }: { id: number }) {
  const qc = useQueryClient();
  const key = ["labels", id] as const;
  const labels = useQuery({ queryKey: key, queryFn: () => fetchLabels(id) });
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const shown = labels.data;

  function add() {
    const label = draft.trim();
    if (!label || !shown || shown.includes(label)) return;
    setError(null);
    setDraft("");
    qc.setQueryData<string[]>(key, list => list && [...list, label]);
    addLabel(id, label).then(
      answer => {
        qc.setQueryData<string[]>(key, () => answer);
      },
      (failure: unknown) => {
        qc.setQueryData<string[]>(key, list => list && list.filter(item => item !== label));
        setError(`label error: ${messageOf(failure)}`);
      },
    );
  }

  function remove(label: string) {
    if (!shown) return;
    const index = shown.indexOf(label);
    setError(null);
    qc.setQueryData<string[]>(key, list => list && list.filter(item => item !== label));
    removeLabel(id, label).then(
      answer => {
        qc.setQueryData<string[]>(key, () => answer);
      },
      (failure: unknown) => {
        qc.setQueryData<string[]>(key, list =>
          list && !list.includes(label) ? insertAt(list, index, label) : list,
        );
        setError(`label error: ${messageOf(failure)}`);
      },
    );
  }

  return (
    <section data-testid="labels" aria-label="Labels">
      {labels.isPending && <p>loading labels</p>}
      {labels.isError && <p>{`labels error: ${messageOf(labels.error)}`}</p>}
      <ul>
        {shown?.map(label => (
          <li key={label}>
            <span data-testid="label">{label}</span>
            <button type="button" data-testid="remove-label" onClick={() => remove(label)}>
              {`remove ${label}`}
            </button>
          </li>
        ))}
      </ul>
      <input
        data-testid="label-input"
        aria-label="New label"
        value={draft}
        onChange={e => setDraft(e.target.value)}
      />
      <button type="button" data-testid="add-label" onClick={add}>
        add label
      </button>
      {error !== null && <p>{error}</p>}
    </section>
  );
}

/** Related help for the issue's title as it was when the detail loaded. */
function Related({ title: loadedTitle, onOpenHelp }: { title: string; onOpenHelp: (help: OpenHelp) => void }) {
  const [title] = useState(loadedTitle);
  const hits = useQuery({ queryKey: ["search", title], queryFn: () => search(title) });

  return (
    <section data-testid="related" aria-label="Related help">
      {hits.isPending && <p>finding related help</p>}
      {hits.isError && <p>{`related help failed: ${messageOf(hits.error)}`}</p>}
      {hits.isSuccess &&
        (hits.data.length === 0 ? (
          <p>no related help</p>
        ) : (
          hits.data.slice(0, 3).map(hit => (
            <button
              key={hit.id}
              type="button"
              data-testid="related-hit"
              onClick={() => onOpenHelp({ query: title, hitId: hit.id })}
            >
              {hit.name}
            </button>
          ))
        ))}
    </section>
  );
}
