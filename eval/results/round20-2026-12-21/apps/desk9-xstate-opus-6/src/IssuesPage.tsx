import { useSelector } from "@xstate/react";
import type { ActorRefFrom, SnapshotFrom } from "xstate";
import {
  issuesMachine,
  visibleComments,
  visibleIssues,
  visibleLabels,
  visibleTitle,
} from "./issuesMachine";

type IssuesActor = ActorRefFrom<typeof issuesMachine>;
type IssuesSnapshot = SnapshotFrom<typeof issuesMachine>;

export function IssuesPage({ actor }: { actor: IssuesActor }) {
  const state = useSelector(actor, s => s);
  const { context } = state;
  const send = actor.send;

  return (
    <section className="issues">
      <div className="toolbar">
        <label>
          Current user{" "}
          <input
            data-testid="user"
            value={context.user}
            onChange={e => send({ type: "user.change", value: e.target.value })}
          />
        </label>
        <div className="filters" role="group" aria-label="Filter">
          <button
            type="button"
            data-testid="filter-open"
            aria-pressed={context.filter === "open"}
            onClick={() => send({ type: "filter.set", filter: "open" })}
          >
            Open
          </button>
          <button
            type="button"
            data-testid="filter-closed"
            aria-pressed={context.filter === "closed"}
            onClick={() => send({ type: "filter.set", filter: "closed" })}
          >
            Closed
          </button>
        </div>
      </div>
      <div className="columns">
        <IssueList state={state} send={send} />
        <Detail state={state} send={send} />
      </div>
    </section>
  );
}

type Props = { state: IssuesSnapshot; send: IssuesActor["send"] };

function IssueList({ state, send }: Props) {
  const { context } = state;
  return (
    <div className="list-pane">
      <div data-testid="list" className="list" aria-live="polite">
        {state.matches({ list: "loading" }) && <p className="muted">loading {context.filter} issues</p>}
        {state.matches({ list: "failed" }) && <p className="error">list error: {context.listError}</p>}
        {state.matches({ list: "loaded" }) && (
          <ul>
            {visibleIssues(context).map(issue => (
              <li key={issue.id} className={issue.id === context.selected ? "row selected" : "row"}>
                <button
                  type="button"
                  className="issue"
                  data-testid="issue"
                  aria-current={issue.id === context.selected}
                  onClick={() => send({ type: "issue.select", id: issue.id })}
                >
                  #{issue.id} {issue.title} ({issue.assignee ?? "unassigned"})
                </button>
                <button
                  type="button"
                  data-testid="row-assign"
                  onClick={() => send({ type: "row.assign", id: issue.id })}
                >
                  assign to {context.user}
                </button>
                {context.filter === "open" && (
                  <button type="button" data-testid="row-close" onClick={() => send({ type: "row.close", id: issue.id })}>
                    close
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {context.rowError !== null && (
        <p data-testid="row-error" className="error" role="alert">
          {context.rowError}
        </p>
      )}
    </div>
  );
}

function Detail({ state, send }: Props) {
  const { context } = state;
  const id = context.selected;
  if (id === null) {
    return (
      <div data-testid="detail" className="detail">
        <p className="muted">select an issue</p>
      </div>
    );
  }
  const { errors, detail } = context;
  const loaded = state.matches({ selection: { selected: { issue: "loaded" } } });

  return (
    <div data-testid="detail" className="detail">
      <div className="detail-head">
        {state.matches({ selection: { selected: { issue: "loading" } } }) && <p className="muted">loading #{id}</p>}
        {loaded && detail === null && <p className="error">detail error: issue #{id} not found</p>}
        {state.matches({ selection: { selected: { issue: "failed" } } }) && (
          <p className="error">detail error: {context.detailError}</p>
        )}
        {loaded && detail !== null && (
          <>
            <h2>
              #{detail.id} {visibleTitle(context, detail)}
            </h2>
            <p className="body">{detail.body}</p>
          </>
        )}
        <button type="button" data-testid="retry" onClick={() => send({ type: "detail.retry" })}>
          retry
        </button>
      </div>

      <div className="actions">
        <button type="button" data-testid="assign" onClick={() => send({ type: "assign.click" })}>
          assign to {context.user}
        </button>
        <button type="button" data-testid="close" onClick={() => send({ type: "close.click" })}>
          close
        </button>
        <form
          className="inline"
          onSubmit={e => {
            e.preventDefault();
            send({ type: "rename.click" });
          }}
        >
          <input
            data-testid="title-input"
            aria-label="New title"
            placeholder="New title"
            value={context.titleDraft}
            onChange={e => send({ type: "title.change", value: e.target.value })}
          />
          <button type="submit" data-testid="rename">
            rename
          </button>
        </form>
      </div>
      {errors.assign !== null && <p className="error" role="alert">{errors.assign}</p>}
      {errors.rename !== null && <p className="error" role="alert">{errors.rename}</p>}
      {errors.close !== null && <p className="error" role="alert">{errors.close}</p>}

      <Labels state={state} send={send} />
      <Comments state={state} send={send} />
      {loaded && detail !== null && <Related state={state} send={send} />}
    </div>
  );
}

function Labels({ state, send }: Props) {
  const { context } = state;
  return (
    <div className="labels-pane">
      <h3>Labels</h3>
      <div data-testid="labels" className="labels">
        {state.matches({ selection: { selected: { labels: "loading" } } }) && <p className="muted">loading labels</p>}
        {state.matches({ selection: { selected: { labels: "failed" } } }) && (
          <p className="error">labels error: {context.labelsError}</p>
        )}
        <ul>
            {visibleLabels(context).map(label => (
              <li key={label} className="label-row">
                <span data-testid="label" className="label">
                  {label}
                </span>
                <button
                  type="button"
                  data-testid="remove-label"
                  onClick={() => send({ type: "label.remove", label })}
                >
                  remove {label}
                </button>
              </li>
            ))}
        </ul>
      </div>
      <form
        className="inline"
        onSubmit={e => {
          e.preventDefault();
          send({ type: "label.add" });
        }}
      >
        <input
          data-testid="label-input"
          aria-label="New label"
          placeholder="New label"
          value={context.labelDraft}
          onChange={e => send({ type: "label.change", value: e.target.value })}
        />
        <button type="submit" data-testid="add-label">
          add label
        </button>
      </form>
      {context.errors.label !== null && <p className="error" role="alert">{context.errors.label}</p>}
    </div>
  );
}

function Comments({ state, send }: Props) {
  const { context } = state;
  return (
    <div className="comments-pane">
      <h3>Comments</h3>
      <div data-testid="comments" className="comments">
        {state.matches({ selection: { selected: { comments: "loading" } } }) && (
          <p className="muted">loading comments</p>
        )}
        {state.matches({ selection: { selected: { comments: "failed" } } }) && (
          <p className="error">comments error: {context.commentsError}</p>
        )}
        <ul>
            {visibleComments(context).map(c => (
              <li key={c.key} data-testid="comment" className={c.sending ? "comment sending" : "comment"}>
                {c.text}
                {c.sending ? " (sending…)" : ""}
              </li>
            ))}
        </ul>
      </div>
      <form
        className="inline"
        onSubmit={e => {
          e.preventDefault();
          send({ type: "post.click" });
        }}
      >
        <input
          data-testid="comment-input"
          aria-label="Comment"
          placeholder="Comment"
          value={context.commentDraft}
          onChange={e => send({ type: "comment.change", value: e.target.value })}
        />
        <button type="submit" data-testid="post">
          post
        </button>
      </form>
      {context.errors.post !== null && <p className="error" role="alert">{context.errors.post}</p>}
    </div>
  );
}

function Related({ state, send }: Props) {
  const { context } = state;
  return (
    <div data-testid="related" className="related">
      <h3>Related help</h3>
      {state.matches({ selection: { selected: { related: "searching" } } }) && (
        <p className="muted">finding related help</p>
      )}
      {state.matches({ selection: { selected: { related: "failed" } } }) && (
        <p className="error">related help failed: {context.relatedError}</p>
      )}
      {state.matches({ selection: { selected: { related: "found" } } }) &&
        (context.related.length === 0 ? (
          <p className="muted">no related help</p>
        ) : (
          <ul>
            {context.related.slice(0, 3).map(hit => (
              <li key={hit.id}>
                <button
                  type="button"
                  data-testid="related-hit"
                  onClick={() => send({ type: "related.open", hitId: hit.id })}
                >
                  {hit.name}
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}
