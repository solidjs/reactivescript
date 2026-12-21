import { useEffect, useState } from "react";
import { addComment, addLabel, fetchComments, fetchLabels, removeLabel, search } from "./api";
import type { Comment as IssueComment, Hit, IssueDetail as IssueData } from "./api";
import type { HelpSeed } from "./HelpPage";
import { errorMessage } from "./util";

export type DetailState =
  | { id: number; status: "loading" }
  | { id: number; status: "ok"; issue: IssueData }
  | { id: number; status: "notfound" }
  | { id: number; status: "error"; error: string };

export type DetailErrors = { assign: string | null; rename: string | null; close: string | null };

type LoadState = { status: "loading" } | { status: "ok" } | { status: "error"; error: string };

type Posted = IssueComment & { key: number; sending: boolean };

let lastKey = 0;
function nextKey(): number {
  lastKey += 1;
  return lastKey;
}

type Props = {
  detail: DetailState | null;
  user: string;
  errors: DetailErrors;
  onRetry: () => void;
  onAssign: () => void;
  onRename: (title: string) => void;
  onClose: () => void;
  onOpenHelp: (seed: HelpSeed) => void;
};

export default function IssueDetailPane({
  detail,
  user,
  errors,
  onRetry,
  onAssign,
  onRename,
  onClose,
  onOpenHelp,
}: Props) {
  const [title, setTitle] = useState("");

  if (detail === null) {
    return (
      <section data-testid="detail" aria-label="Issue detail">
        <p>select an issue</p>
      </section>
    );
  }

  const id = detail.id;

  return (
    <section data-testid="detail" aria-label="Issue detail">
      {detail.status === "loading" && <p>{`loading #${id}`}</p>}
      {detail.status === "ok" && (
        <div>
          <h2>{`#${id} ${detail.issue.title}`}</h2>
          <p>{detail.issue.body}</p>
        </div>
      )}
      {detail.status === "notfound" && <p role="alert">{`detail error: issue #${id} not found`}</p>}
      {detail.status === "error" && <p role="alert">{`detail error: ${detail.error}`}</p>}
      <div>
        <button type="button" data-testid="retry" onClick={onRetry}>
          retry
        </button>
      </div>

      <div>
        <button type="button" data-testid="assign" disabled={user === ""} onClick={onAssign}>
          {`assign to ${user}`}
        </button>
        {errors.assign !== null && <p role="alert">{errors.assign}</p>}
      </div>

      <div>
        <input
          data-testid="title-input"
          aria-label="New title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button
          type="button"
          data-testid="rename"
          onClick={() => {
            const next = title.trim();
            if (next !== "") onRename(next);
          }}
        >
          rename
        </button>
        {errors.rename !== null && <p role="alert">{errors.rename}</p>}
      </div>

      <div>
        <button type="button" data-testid="close" onClick={onClose}>
          close
        </button>
        {errors.close !== null && <p role="alert">{errors.close}</p>}
      </div>

      {detail.status === "ok" && <RelatedHelp title={detail.issue.title} onOpenHelp={onOpenHelp} />}

      <IssueComments id={id} user={user} />
      <IssueLabels id={id} />
    </section>
  );
}

function RelatedHelp({ title, onOpenHelp }: { title: string; onOpenHelp: (seed: HelpSeed) => void }) {
  const [query] = useState(title);
  const [state, setState] = useState<
    { status: "loading" } | { status: "ok"; hits: Hit[] } | { status: "error"; error: string }
  >({ status: "loading" });

  useEffect(() => {
    let ignore = false;
    search(query).then(
      (hits) => {
        if (!ignore) setState({ status: "ok", hits: hits.slice(0, 3) });
      },
      (e: unknown) => {
        if (!ignore) setState({ status: "error", error: errorMessage(e) });
      },
    );
    return () => {
      ignore = true;
    };
  }, [query]);

  return (
    <section data-testid="related" aria-label="Related help">
      {state.status === "loading" && "finding related help"}
      {state.status === "error" && `related help failed: ${state.error}`}
      {state.status === "ok" && state.hits.length === 0 && "no related help"}
      {state.status === "ok" &&
        state.hits.map((hit) => (
          <button
            key={hit.id}
            type="button"
            data-testid="related-hit"
            onClick={() => onOpenHelp({ query, id: hit.id })}
          >
            {hit.name}
          </button>
        ))}
    </section>
  );
}

function IssueComments({ id, user }: { id: number; user: string }) {
  const [loaded, setLoaded] = useState<LoadState>({ status: "loading" });
  const [comments, setComments] = useState<Posted[]>([]);
  const [draft, setDraft] = useState("");
  const [postError, setPostError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    fetchComments(id).then(
      (list) => {
        if (ignore) return;
        const rows = list.map((c) => ({ author: c.author, text: c.text, key: nextKey(), sending: false }));
        setComments((prev) => [...rows, ...prev]);
        setLoaded({ status: "ok" });
      },
      (e: unknown) => {
        if (!ignore) setLoaded({ status: "error", error: errorMessage(e) });
      },
    );
    return () => {
      ignore = true;
    };
  }, [id]);

  function post() {
    const text = draft.trim();
    if (text === "" || user === "") return;
    const key = nextKey();
    setDraft("");
    setPostError(null);
    setComments((cs) => [...cs, { key, author: user, text, sending: true }]);
    addComment(id, user, text).then(
      () => setComments((cs) => cs.map((c) => (c.key === key ? { ...c, sending: false } : c))),
      (e: unknown) => {
        setComments((cs) => cs.filter((c) => c.key !== key));
        setPostError(`post error: ${errorMessage(e)}`);
      },
    );
  }

  return (
    <section aria-label="Comments">
      <div data-testid="comments">
        {loaded.status === "loading" && "loading comments"}
        {loaded.status === "error" && `comments error: ${loaded.error}`}
        <ul>
          {comments.map((c) => (
            <li key={c.key} data-testid="comment">
              {`${c.author}: ${c.text}${c.sending ? " (sending…)" : ""}`}
            </li>
          ))}
        </ul>
      </div>
      <input
        data-testid="comment-input"
        aria-label="Comment"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <button type="button" data-testid="post" disabled={user === ""} onClick={post}>
        post
      </button>
      {postError !== null && <p role="alert">{postError}</p>}
    </section>
  );
}

function IssueLabels({ id }: { id: number }) {
  const [loaded, setLoaded] = useState<LoadState>({ status: "loading" });
  const [labels, setLabels] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [labelError, setLabelError] = useState<string | null>(null);
  const ready = loaded.status === "ok";

  useEffect(() => {
    let ignore = false;
    fetchLabels(id).then(
      (ls) => {
        if (ignore) return;
        setLabels(ls);
        setLoaded({ status: "ok" });
      },
      (e: unknown) => {
        if (!ignore) setLoaded({ status: "error", error: errorMessage(e) });
      },
    );
    return () => {
      ignore = true;
    };
  }, [id]);

  function addNewLabel() {
    const label = input.trim();
    if (!ready || label === "" || labels.includes(label)) return;
    setInput("");
    setLabelError(null);
    setLabels((ls) => [...ls, label]);
    addLabel(id, label).then(
      (server) => setLabels(server),
      (e: unknown) => {
        setLabels((ls) => ls.filter((x) => x !== label));
        setLabelError(`label error: ${errorMessage(e)}`);
      },
    );
  }

  function removeOne(label: string) {
    if (!ready) return;
    const index = labels.indexOf(label);
    setLabelError(null);
    setLabels((ls) => ls.filter((x) => x !== label));
    removeLabel(id, label).then(
      (server) => setLabels(server),
      (e: unknown) => {
        setLabels((ls) => {
          if (ls.includes(label)) return ls;
          const next = [...ls];
          next.splice(Math.min(index, next.length), 0, label);
          return next;
        });
        setLabelError(`label error: ${errorMessage(e)}`);
      },
    );
  }

  return (
    <section aria-label="Labels">
      <div data-testid="labels">
        {loaded.status === "loading" && "loading labels"}
        {loaded.status === "error" && `labels error: ${loaded.error}`}
        {ready && (
          <ul>
            {labels.map((l) => (
              <li key={l}>
                <span data-testid="label">{l}</span>
                <button type="button" data-testid="remove-label" onClick={() => removeOne(l)}>
                  {`remove ${l}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <input
        data-testid="label-input"
        aria-label="Label"
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <button type="button" data-testid="add-label" onClick={addNewLabel}>
        add
      </button>
      {labelError !== null && <p role="alert">{labelError}</p>}
    </section>
  );
}
