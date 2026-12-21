import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { detailTitle, issuesMachine, visibleIssues, visibleLabels } from "../machines/issues";

type IssuesActor = ActorRefFrom<typeof issuesMachine>;

const MAX_RELATED = 3;

export function IssuesPage({ actor }: { actor: IssuesActor }) {
  const snap = useSelector(actor, s => s);
  const c = snap.context;
  const send = actor.send;
  const rows = visibleIssues(c);
  const showsOpen = c.listFilter === "open" && c.filter === "open";

  return (
    <div>
      <div className="toolbar">
        <label>
          Current user{" "}
          <input data-testid="user" value={c.user} onChange={e => send({ type: "user.change", value: e.target.value })} />
        </label>
        <span role="group" aria-label="Filter">
          <button type="button" data-testid="filter-open" aria-pressed={c.filter === "open"} onClick={() => send({ type: "filter.set", value: "open" })}>
            open
          </button>{" "}
          <button type="button" data-testid="filter-closed" aria-pressed={c.filter === "closed"} onClick={() => send({ type: "filter.set", value: "closed" })}>
            closed
          </button>
        </span>
      </div>
      {c.rowError !== null && (
        <p className="error" role="alert" data-testid="row-error">
          row error: {c.rowError}
        </p>
      )}
      <div className="issues">
        <div className="panel" data-testid="list" aria-busy={snap.matches({ list: "loading" })}>
          {snap.matches({ list: "loading" }) && <p className="muted">loading {c.filter} issues</p>}
          {snap.matches({ list: "failed" }) && <p className="error">list error: {c.listError}</p>}
          {snap.matches({ list: "loaded" }) &&
            (rows.length === 0 ? (
              <p className="muted">no {c.listFilter} issues</p>
            ) : (
              <ul className="rows">
                {rows.map(issue => (
                  <li key={issue.id}>
                    <button
                      type="button"
                      className="issue-row"
                      data-testid="issue"
                      aria-current={issue.id === c.selectedId}
                      onClick={() => send({ type: "select", id: issue.id })}
                    >
                      #{issue.id} {issue.title} ({issue.assignee ?? "unassigned"})
                    </button>
                    <button type="button" data-testid="row-assign" onClick={() => send({ type: "row.assign", id: issue.id })}>
                      assign to {c.user}
                    </button>
                    {showsOpen && (
                      <button type="button" data-testid="row-close" onClick={() => send({ type: "row.close", id: issue.id })}>
                        close
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ))}
        </div>
        <div className="panel" data-testid="detail">
          {c.selectedId === null ? <p className="muted">select an issue</p> : <Detail actor={actor} />}
        </div>
      </div>
    </div>
  );
}

function Detail({ actor }: { actor: IssuesActor }) {
  const snap = useSelector(actor, s => s);
  const c = snap.context;
  const send = actor.send;
  const id = c.selectedId;
  const issueLoaded = snap.matches({ detail: { selected: { issue: "loaded" } } });
  const labels = visibleLabels(c);

  return (
    <div>
      {snap.matches({ detail: { selected: { issue: "loading" } } }) && <p className="muted">loading #{id}</p>}
      {snap.matches({ detail: { selected: { issue: "notFound" } } }) && <p className="error">detail error: issue #{id} not found</p>}
      {snap.matches({ detail: { selected: { issue: "failed" } } }) && <p className="error">detail error: {c.detailError}</p>}
      {issueLoaded && c.detail && (
        <>
          <h2>
            #{c.detail.id} {detailTitle(c)}
          </h2>
          <p>{c.detail.body}</p>
        </>
      )}
      <div className="toolbar">
        <button type="button" data-testid="retry" onClick={() => send({ type: "retry" })}>
          retry
        </button>
        <button type="button" data-testid="assign" onClick={() => send({ type: "assign" })}>
          assign to {c.user}
        </button>
        <button type="button" data-testid="close" onClick={() => send({ type: "close" })}>
          close
        </button>
      </div>
      {c.assignError !== null && <p className="error" role="alert">assign error: {c.assignError}</p>}
      {c.closeError !== null && <p className="error" role="alert">close error: {c.closeError}</p>}

      <form
        className="inline-form"
        onSubmit={e => {
          e.preventDefault();
          send({ type: "rename" });
        }}
      >
        <input
          data-testid="title-input"
          aria-label="New title"
          placeholder="new title"
          value={c.titleInput}
          onChange={e => send({ type: "titleInput.change", value: e.target.value })}
        />
        <button type="submit" data-testid="rename">
          rename
        </button>
      </form>
      {c.renameError !== null && <p className="error" role="alert">rename error: {c.renameError}</p>}

      {issueLoaded && (
        <div className="section" data-testid="related">
          <h3>Related help</h3>
          {snap.matches({ detail: { selected: { related: "searching" } } }) && <p className="muted">finding related help</p>}
          {snap.matches({ detail: { selected: { related: "failed" } } }) && <p className="error">related help failed: {c.relatedError}</p>}
          {snap.matches({ detail: { selected: { related: "done" } } }) &&
            (c.relatedHits.length === 0 ? (
              <p className="muted">no related help</p>
            ) : (
              <div className="hits">
                {c.relatedHits.slice(0, MAX_RELATED).map(hit => (
                  <div key={hit.id}>
                    <button type="button" data-testid="related-hit" onClick={() => send({ type: "related.open", hitId: hit.id })}>
                      {hit.name}
                    </button>
                  </div>
                ))}
              </div>
            ))}
        </div>
      )}

      <div className="section">
        <h3>Labels</h3>
        <div data-testid="labels">
          {snap.matches({ detail: { selected: { labels: "loading" } } }) && <p className="muted">loading labels</p>}
          {snap.matches({ detail: { selected: { labels: "failed" } } }) && <p className="error">labels error: {c.labelsError}</p>}
          {snap.matches({ detail: { selected: { labels: "loaded" } } }) &&
            labels.map(label => (
              <span className="chip" key={label}>
                <span data-testid="label">{label}</span>
                <button type="button" data-testid="remove-label" onClick={() => send({ type: "label.remove", label })}>
                  remove {label}
                </button>
              </span>
            ))}
        </div>
        <form
          className="inline-form"
          onSubmit={e => {
            e.preventDefault();
            send({ type: "label.add" });
          }}
        >
          <input
            data-testid="label-input"
            aria-label="New label"
            placeholder="label"
            value={c.labelInput}
            onChange={e => send({ type: "labelInput.change", value: e.target.value })}
          />
          <button type="submit" data-testid="add-label">
            add label
          </button>
        </form>
        {c.labelError !== null && <p className="error" role="alert">label error: {c.labelError}</p>}
      </div>

      <div className="section">
        <h3>Comments</h3>
        <div data-testid="comments">
          {snap.matches({ detail: { selected: { comments: "loading" } } }) && <p className="muted">loading comments</p>}
          {snap.matches({ detail: { selected: { comments: "failed" } } }) && <p className="error">comments error: {c.commentsError}</p>}
          <ul className="rows">
            {snap.matches({ detail: { selected: { comments: "loaded" } } }) &&
              c.comments.map((comment, i) => (
                <li key={`c${i}`} data-testid="comment">
                  {comment.author}: {comment.text}
                </li>
              ))}
            {c.posts.map(post => (
              <li key={`p${post.seq}`} data-testid="comment">
                {post.author}: {post.text}
                {post.sending ? " (sending…)" : ""}
              </li>
            ))}
          </ul>
        </div>
        <form
          className="inline-form"
          onSubmit={e => {
            e.preventDefault();
            send({ type: "post" });
          }}
        >
          <input
            data-testid="comment-input"
            aria-label="Comment"
            placeholder="comment"
            value={c.commentInput}
            onChange={e => send({ type: "commentInput.change", value: e.target.value })}
          />
          <button type="submit" data-testid="post">
            post
          </button>
        </form>
        {c.postError !== null && <p className="error" role="alert">post error: {c.postError}</p>}
      </div>
    </div>
  );
}
