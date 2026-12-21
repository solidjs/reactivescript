import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { Hit } from "../api.js";
import {
  detailTitle,
  issuesMachine,
  visibleComments,
  visibleIssues,
  visibleLabels,
  type IssuesContext,
} from "../machines/issues";

type IssuesActor = ActorRefFrom<typeof issuesMachine>;
type IssuesSnapshot = ReturnType<IssuesActor["getSnapshot"]>;

export type OpenRelated = (query: string, hits: Hit[], hitId: number) => void;

const MAX_RELATED = 3;

export function IssuesPage({ actor, onOpenRelated }: { actor: IssuesActor; onOpenRelated: OpenRelated }) {
  const snapshot = useSelector(actor, (s) => s);
  const ctx = snapshot.context;
  const send = actor.send;

  return (
    <div className="issues-page">
      <div className="toolbar">
        <label>
          Current user{" "}
          <input
            data-testid="user"
            value={ctx.user}
            onChange={(e) => send({ type: "user.change", value: e.target.value })}
          />
        </label>
        <div className="segmented" role="group" aria-label="Filter">
          <button
            data-testid="filter-open"
            aria-pressed={ctx.filter === "open"}
            onClick={() => send({ type: "filter.set", filter: "open" })}
          >
            Open
          </button>
          <button
            data-testid="filter-closed"
            aria-pressed={ctx.filter === "closed"}
            onClick={() => send({ type: "filter.set", filter: "closed" })}
          >
            Closed
          </button>
        </div>
      </div>
      {ctx.rowError !== null && (
        <p className="error" role="alert" data-testid="row-error">
          {ctx.rowError}
        </p>
      )}
      <div className="columns">
        <IssueList snapshot={snapshot} actor={actor} />
        <Detail snapshot={snapshot} actor={actor} onOpenRelated={onOpenRelated} />
      </div>
    </div>
  );
}

function IssueList({ snapshot, actor }: { snapshot: IssuesSnapshot; actor: IssuesActor }) {
  const ctx = snapshot.context;
  const send = actor.send;
  let body;
  if (snapshot.matches({ list: "loading" })) {
    body = <p className="muted">loading {ctx.filter} issues</p>;
  } else if (snapshot.matches({ list: "failed" })) {
    body = <p className="error">list error: {ctx.listError}</p>;
  } else {
    const issues = visibleIssues(ctx);
    body =
      issues.length === 0 ? (
        <p className="muted">no {ctx.filter} issues</p>
      ) : (
        <ul className="rows">
          {issues.map((issue) => (
            <li key={issue.id} className={issue.id === ctx.selectedId ? "row selected" : "row"}>
              <button
                className="row-main"
                data-testid="issue"
                aria-current={issue.id === ctx.selectedId ? "true" : undefined}
                onClick={() => send({ type: "issue.select", id: issue.id })}
              >
                #{issue.id} {issue.title} ({issue.assignee ?? "unassigned"})
              </button>
              <button data-testid="row-assign" onClick={() => send({ type: "assign", id: issue.id, source: "row" })}>
                assign to {ctx.user}
              </button>
              {ctx.filter === "open" && (
                <button data-testid="row-close" onClick={() => send({ type: "close", id: issue.id, source: "row" })}>
                  close
                </button>
              )}
            </li>
          ))}
        </ul>
      );
  }
  return (
    <section className="panel list" data-testid="list" aria-label="Issues">
      {body}
    </section>
  );
}

function Detail({
  snapshot,
  actor,
  onOpenRelated,
}: {
  snapshot: IssuesSnapshot;
  actor: IssuesActor;
  onOpenRelated: OpenRelated;
}) {
  const ctx = snapshot.context;
  const send = actor.send;
  const id = ctx.selectedId;

  if (id === null || !snapshot.matches({ detail: "selected" })) {
    return (
      <section className="panel detail" data-testid="detail" aria-label="Issue detail">
        <p className="muted">select an issue</p>
      </section>
    );
  }

  const loaded = snapshot.matches({ detail: { selected: { issue: "loaded" } } });
  let head;
  if (snapshot.matches({ detail: { selected: { issue: "loading" } } })) {
    head = <p className="muted">loading #{id}</p>;
  } else if (snapshot.matches({ detail: { selected: { issue: "missing" } } })) {
    head = <p className="error">detail error: issue #{id} not found</p>;
  } else if (snapshot.matches({ detail: { selected: { issue: "failed" } } })) {
    head = <p className="error">detail error: {ctx.detailError}</p>;
  } else {
    head = (
      <>
        <h2>
          #{id} {detailTitle(ctx)}
        </h2>
        <p className="body">{ctx.detail?.body}</p>
      </>
    );
  }

  return (
    <section className="panel detail" data-testid="detail" aria-label="Issue detail">
      {head}
      <div className="actions">
        <button data-testid="retry" onClick={() => send({ type: "detail.retry" })}>
          retry
        </button>
        <button data-testid="assign" onClick={() => send({ type: "assign", id, source: "detail" })}>
          assign to {ctx.user}
        </button>
        <button data-testid="close" onClick={() => send({ type: "close", id, source: "detail" })}>
          close
        </button>
      </div>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          send({ type: "rename" });
        }}
      >
        <input
          data-testid="title-input"
          aria-label="New title"
          placeholder="New title"
          value={ctx.titleInput}
          onChange={(e) => send({ type: "title.change", value: e.target.value })}
        />
        <button type="submit" data-testid="rename">
          rename
        </button>
      </form>
      <Errors ctx={ctx} />
      {loaded && <Related snapshot={snapshot} onOpenRelated={onOpenRelated} />}
      <Comments snapshot={snapshot} actor={actor} />
      <Labels snapshot={snapshot} actor={actor} />
    </section>
  );
}

function Errors({ ctx }: { ctx: IssuesContext }) {
  const errors = [ctx.assignError, ctx.renameError, ctx.closeError, ctx.postError, ctx.labelError].filter(
    (e): e is string => e !== null,
  );
  if (errors.length === 0) return null;
  return (
    <div role="alert">
      {errors.map((e) => (
        <p key={e} className="error">
          {e}
        </p>
      ))}
    </div>
  );
}

function Related({ snapshot, onOpenRelated }: { snapshot: IssuesSnapshot; onOpenRelated: OpenRelated }) {
  const ctx = snapshot.context;
  let body;
  if (snapshot.matches({ detail: { selected: { issue: { loaded: "searching" } } } })) {
    body = <p className="muted">finding related help</p>;
  } else if (snapshot.matches({ detail: { selected: { issue: { loaded: "failed" } } } })) {
    body = <p className="error">related help failed: {ctx.relatedError}</p>;
  } else if (ctx.related.length === 0) {
    body = <p className="muted">no related help</p>;
  } else {
    body = (
      <ul className="chips">
        {ctx.related.slice(0, MAX_RELATED).map((hit) => (
          <li key={hit.id}>
            <button data-testid="related-hit" onClick={() => onOpenRelated(ctx.relatedQuery, ctx.related, hit.id)}>
              {hit.name}
            </button>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="sub" data-testid="related">
      <h3>Related help</h3>
      {body}
    </div>
  );
}

function Comments({ snapshot, actor }: { snapshot: IssuesSnapshot; actor: IssuesActor }) {
  const ctx = snapshot.context;
  const send = actor.send;
  let body;
  if (snapshot.matches({ detail: { selected: { comments: "loading" } } })) {
    body = <p className="muted">loading comments</p>;
  } else if (snapshot.matches({ detail: { selected: { comments: "failed" } } })) {
    body = <p className="error">comments error: {ctx.commentsError}</p>;
  }
  const comments = visibleComments(ctx);
  const showRows = snapshot.matches({ detail: { selected: { comments: "ready" } } }) || comments.some((c) => c.sending);
  return (
    <div className="sub">
      <h3>Comments</h3>
      <div data-testid="comments">
        {body}
        {showRows && (
          <ul className="comments">
            {comments
              .filter((c) => c.sending || snapshot.matches({ detail: { selected: { comments: "ready" } } }))
              .map((c) => (
                <li key={c.key} data-testid="comment" className={c.sending ? "muted" : undefined}>
                  {c.author}: {c.text}
                  {c.sending ? " (sending…)" : ""}
                </li>
              ))}
          </ul>
        )}
      </div>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          send({ type: "post" });
        }}
      >
        <input
          data-testid="comment-input"
          aria-label="Comment"
          placeholder="Add a comment"
          value={ctx.commentInput}
          onChange={(e) => send({ type: "comment.change", value: e.target.value })}
        />
        <button type="submit" data-testid="post">
          post
        </button>
      </form>
    </div>
  );
}

function Labels({ snapshot, actor }: { snapshot: IssuesSnapshot; actor: IssuesActor }) {
  const ctx = snapshot.context;
  const send = actor.send;
  let body;
  if (snapshot.matches({ detail: { selected: { labels: "loading" } } })) {
    body = <p className="muted">loading labels</p>;
  } else if (snapshot.matches({ detail: { selected: { labels: "failed" } } })) {
    body = <p className="error">labels error: {ctx.labelsError}</p>;
  } else {
    body = (
      <ul className="chips">
        {visibleLabels(ctx).map((label) => (
          <li key={label} className="chip">
            <span data-testid="label">{label}</span>{" "}
            <button data-testid="remove-label" onClick={() => send({ type: "label.remove", label })}>
              remove {label}
            </button>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="sub">
      <h3>Labels</h3>
      <div data-testid="labels">{body}</div>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          send({ type: "label.add" });
        }}
      >
        <input
          data-testid="label-input"
          aria-label="Label"
          placeholder="Add a label"
          value={ctx.labelInput}
          onChange={(e) => send({ type: "label.change", value: e.target.value })}
        />
        <button type="submit" data-testid="add-label">
          add label
        </button>
      </form>
    </div>
  );
}
