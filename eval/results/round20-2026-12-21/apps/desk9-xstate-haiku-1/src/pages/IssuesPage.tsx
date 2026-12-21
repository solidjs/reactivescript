import { useEffect } from "react";
import { useMachine } from "@xstate/react";
import type { SnapshotFrom } from "xstate";
import type { AppEvent } from "../machines/app.js";
import { newId } from "../ids.js";
import { issuesMachine, type IssuesEvent } from "../machines/issues.js";

type Snap = SnapshotFrom<typeof issuesMachine>;
type Send = (event: IssuesEvent) => void;

export function IssuesPage({ app }: { app: (event: AppEvent) => void }) {
  const [snap, send] = useMachine(issuesMachine);
  const c = snap.context;

  // The count follows the open list whenever that list is the one shown.
  const count = snap.matches({ list: "ready" }) && c.filter === "open" ? c.items.length : undefined;
  useEffect(() => {
    if (count !== undefined) app({ type: "OPEN_COUNT", count });
  }, [count, app]);

  return (
    <section>
      <label>
        Current user{" "}
        <input data-testid="user" value={c.user} onChange={(e) => send({ type: "SET_USER", value: e.target.value })} />
      </label>

      <div>
        <button
          type="button"
          data-testid="filter-open"
          aria-pressed={c.filter === "open"}
          onClick={() => send({ type: "FILTER", filter: "open" })}
        >
          open
        </button>
        <button
          type="button"
          data-testid="filter-closed"
          aria-pressed={c.filter === "closed"}
          onClick={() => send({ type: "FILTER", filter: "closed" })}
        >
          closed
        </button>
      </div>

      <div data-testid="list">
        {snap.matches({ list: "loading" }) && <p>{`loading ${c.filter} issues`}</p>}
        {snap.matches({ list: "failed" }) && <p>{`list error: ${c.listError ?? ""}`}</p>}
        {snap.matches({ list: "ready" }) && (
          <ul>
            {c.items.map((issue) => (
              <li key={issue.id}>
                <button type="button" data-testid="issue" onClick={() => send({ type: "SELECT", id: issue.id })}>
                  {`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`}
                </button>
                <button type="button" data-testid="row-assign" onClick={() => send({ type: "ROW_ASSIGN", id: issue.id })}>
                  {`assign to ${c.user}`}
                </button>
                {c.filter === "open" && (
                  <button type="button" data-testid="row-close" onClick={() => send({ type: "ROW_CLOSE", id: issue.id })}>
                    close
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {c.rowError && <p data-testid="row-error">{`row error: ${c.rowError}`}</p>}

      <section data-testid="detail">
        <Detail snap={snap} send={send} app={app} />
      </section>
    </section>
  );
}

function Detail({ snap, send, app }: { snap: Snap; send: Send; app: (event: AppEvent) => void }) {
  const c = snap.context;
  if (!snap.matches({ selection: "selected" })) return <p>select an issue</p>;
  const id = c.selectedId;

  return (
    <>
      {snap.matches({ selection: { selected: { issue: "loading" } } }) && <p>{`loading #${id}`}</p>}
      {snap.matches({ selection: { selected: { issue: "notFound" } } }) && (
        <p>{`detail error: issue #${id} not found`}</p>
      )}
      {snap.matches({ selection: { selected: { issue: "failed" } } }) && (
        <p>{`detail error: ${c.issueError ?? ""}`}</p>
      )}
      {c.issue && snap.matches({ selection: { selected: { issue: "ready" } } }) && (
        <>
          <h2>{`#${c.issue.id} ${c.issue.title}`}</h2>
          <p>{c.issue.body}</p>
        </>
      )}
      <button type="button" data-testid="retry" onClick={() => send({ type: "RETRY" })}>
        retry
      </button>

      <div>
        <button type="button" data-testid="assign" onClick={() => send({ type: "ASSIGN" })}>
          {`assign to ${c.user}`}
        </button>
        {c.assignError && <p data-testid="assign-error">{c.assignError}</p>}
      </div>

      <div>
        <input
          data-testid="title-input"
          value={c.renameDraft}
          onChange={(e) => send({ type: "SET_RENAME", value: e.target.value })}
        />
        <button type="button" data-testid="rename" onClick={() => send({ type: "RENAME" })}>
          rename
        </button>
        {c.renameError && <p>{`rename error: ${c.renameError}`}</p>}
      </div>

      <div>
        <button type="button" data-testid="close" onClick={() => send({ type: "CLOSE" })}>
          close
        </button>
        {c.closeError && <p>{`close error: ${c.closeError}`}</p>}
      </div>

      <Comments snap={snap} send={send} />
      <Labels snap={snap} send={send} />
      {c.issue && snap.matches({ selection: { selected: { issue: "ready" } } }) && (
        <Related snap={snap} app={app} />
      )}
    </>
  );
}

function Comments({ snap, send }: { snap: Snap; send: Send }) {
  const c = snap.context;
  const ready = snap.matches({ selection: { selected: { comments: "ready" } } });
  return (
    <section data-testid="comments">
      {snap.matches({ selection: { selected: { comments: "loading" } } }) && <p>loading comments</p>}
      {snap.matches({ selection: { selected: { comments: "failed" } } }) && (
        <p>{`comments error: ${c.commentsError ?? ""}`}</p>
      )}
      {ready && (
        <ul>
          {c.comments.map((comment, i) => (
            <li key={comment.key ?? `c${i}`} data-testid="comment">
              {`${comment.author}: ${comment.text}${comment.key ? " (sending…)" : ""}`}
            </li>
          ))}
        </ul>
      )}
      <div>
        <input
          data-testid="comment-input"
          value={c.commentDraft}
          onChange={(e) => send({ type: "SET_COMMENT", value: e.target.value })}
        />
        <button
          type="button"
          data-testid="post"
          onClick={() => send({ type: "POST", key: newId() })}
        >
          post
        </button>
      </div>
      {c.postError && <p>{`post error: ${c.postError}`}</p>}
    </section>
  );
}

function Labels({ snap, send }: { snap: Snap; send: Send }) {
  const c = snap.context;
  const ready = snap.matches({ selection: { selected: { labels: "ready" } } });
  return (
    <section data-testid="labels">
      {snap.matches({ selection: { selected: { labels: "loading" } } }) && <p>loading labels</p>}
      {snap.matches({ selection: { selected: { labels: "failed" } } }) && (
        <p>{`labels error: ${c.labelsError ?? ""}`}</p>
      )}
      {ready &&
        c.labels.map((label) => (
          <div key={label}>
            <span data-testid="label">{label}</span>
            <button type="button" data-testid="remove-label" onClick={() => send({ type: "REMOVE_LABEL", label })}>
              {`remove ${label}`}
            </button>
          </div>
        ))}
      <div>
        <input
          data-testid="label-input"
          value={c.labelDraft}
          onChange={(e) => send({ type: "SET_LABEL", value: e.target.value })}
        />
        <button type="button" data-testid="add-label" onClick={() => send({ type: "ADD_LABEL" })}>
          add label
        </button>
      </div>
      {c.labelError && <p>{`label error: ${c.labelError}`}</p>}
    </section>
  );
}

function Related({ snap, app }: { snap: Snap; app: (event: AppEvent) => void }) {
  const c = snap.context;
  const title = c.issue?.title ?? "";
  return (
    <section data-testid="related">
      {snap.matches({ selection: { selected: { related: "searching" } } }) && <p>finding related help</p>}
      {snap.matches({ selection: { selected: { related: "failed" } } }) && (
        <p>{`related help failed: ${c.relatedError ?? ""}`}</p>
      )}
      {snap.matches({ selection: { selected: { related: "ready" } } }) && c.related.length === 0 && (
        <p>no related help</p>
      )}
      {snap.matches({ selection: { selected: { related: "ready" } } }) &&
        c.related.map((hit) => (
          <button
            key={hit.id}
            type="button"
            data-testid="related-hit"
            onClick={() => app({ type: "OPEN_HELP", query: title, hitId: hit.id })}
          >
            {hit.name}
          </button>
        ))}
    </section>
  );
}
