import type { FormEvent } from "react";
import { useSelector } from "@xstate/react";
import type { ActorRefFrom, SnapshotFrom } from "xstate";
import {
  detailTitle,
  issuesMachine,
  visibleComments,
  visibleIssues,
  visibleLabels,
  type Filter,
} from "./issuesMachine";

type IssuesActor = ActorRefFrom<typeof issuesMachine>;
type IssuesSnapshot = SnapshotFrom<typeof issuesMachine>;

const submit = (action: () => void) => (e: FormEvent) => {
  e.preventDefault();
  action();
};

export function IssuesPage({ actor }: { actor: IssuesActor }) {
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;
  const send = actor.send;

  const filterButton = (filter: Filter) => (
    <button
      type="button"
      data-testid={`filter-${filter}`}
      aria-pressed={context.filter === filter}
      onClick={() => send({ type: "filter.set", filter })}
    >
      {filter}
    </button>
  );

  return (
    <div className="issues">
      <label>
        Current user{" "}
        <input data-testid="user" value={context.user} onChange={e => send({ type: "user.change", value: e.target.value })} />
      </label>
      <div role="group" aria-label="Filter">
        {filterButton("open")}
        {filterButton("closed")}
      </div>
      {context.rowError !== null && (
        <p data-testid="row-error" role="alert">
          row error: {context.rowError}
        </p>
      )}
      <IssueList snapshot={snapshot} send={send} />
      <Detail snapshot={snapshot} send={send} />
    </div>
  );
}

type PartProps = { snapshot: IssuesSnapshot; send: IssuesActor["send"] };

function IssueList({ snapshot, send }: PartProps) {
  const { context } = snapshot;
  const rows = visibleIssues(context);
  let body;
  if (snapshot.matches({ list: "loading" })) body = <p>loading {context.filter} issues</p>;
  else if (snapshot.matches({ list: "failed" })) body = <p role="alert">list error: {context.listError}</p>;
  else
    body = (
      <ul>
        {(rows ?? []).map(issue => (
          <li key={issue.id} aria-current={context.selection?.id === issue.id ? "true" : undefined}>
            <button type="button" data-testid="issue" onClick={() => send({ type: "issue.select", id: issue.id })}>
              #{issue.id} {issue.title} ({issue.assignee ?? "unassigned"})
            </button>{" "}
            <button type="button" data-testid="row-assign" onClick={() => send({ type: "row.assign", id: issue.id })}>
              assign to {context.user}
            </button>
            {context.filter === "open" && (
              <>
                {" "}
                <button type="button" data-testid="row-close" onClick={() => send({ type: "row.close", id: issue.id })}>
                  close
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    );
  return (
    <section data-testid="list" aria-label="Issues" aria-busy={snapshot.matches({ list: "loading" })}>
      {body}
    </section>
  );
}

function Detail({ snapshot, send }: PartProps) {
  const { context } = snapshot;
  const id = context.selection?.id;
  if (id === undefined)
    return (
      <section data-testid="detail" aria-label="Issue">
        <p>select an issue</p>
      </section>
    );

  const selection = snapshot.value.selection;
  const regions = typeof selection === "object" ? selection.selected : null;
  const at = <R extends keyof NonNullable<typeof regions>>(region: R, state: NonNullable<typeof regions>[R]) =>
    regions !== null && regions[region] === state;
  const { errors } = context;

  let head;
  if (at("detail", "loaded"))
    head = (
      <>
        <h2>
          #{id} {detailTitle(context)}
        </h2>
        <p>{context.detail?.body}</p>
      </>
    );
  else if (at("detail", "notFound")) head = <p role="alert">detail error: issue #{id} not found</p>;
  else if (at("detail", "failed")) head = <p role="alert">detail error: {context.detailError}</p>;
  else head = <p>loading #{id}</p>;

  return (
    <section data-testid="detail" aria-label="Issue">
      {head}
      <button type="button" data-testid="retry" onClick={() => send({ type: "detail.retry" })}>
        retry
      </button>

      <div>
        <button type="button" data-testid="assign" onClick={() => send({ type: "detail.assign" })}>
          assign to {context.user}
        </button>
        {errors.assign !== null && (
          <p data-testid="assign-error" role="alert">
            {errors.assign}
          </p>
        )}
      </div>

      <form onSubmit={submit(() => send({ type: "detail.rename" }))}>
        <input
          data-testid="title-input"
          aria-label="New title"
          value={context.titleInput}
          onChange={e => send({ type: "titleInput.change", value: e.target.value })}
        />{" "}
        <button type="submit" data-testid="rename">
          rename
        </button>
        {errors.rename !== null && (
          <p data-testid="rename-error" role="alert">
            rename error: {errors.rename}
          </p>
        )}
      </form>

      <div>
        <button type="button" data-testid="close" onClick={() => send({ type: "detail.close" })}>
          close
        </button>
        {errors.close !== null && (
          <p data-testid="close-error" role="alert">
            close error: {errors.close}
          </p>
        )}
      </div>

      {at("detail", "loaded") && (
        <div data-testid="related" aria-label="Related help">
          {at("related", "failed") ? (
            <p>related help failed: {context.relatedError}</p>
          ) : at("related", "done") ? (
            context.related.length === 0 ? (
              <p>no related help</p>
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
            )
          ) : (
            <p>finding related help</p>
          )}
        </div>
      )}

      <div data-testid="comments" aria-label="Comments">
        {at("comments", "loading") ? (
          <p>loading comments</p>
        ) : at("comments", "failed") ? (
          <p role="alert">comments error: {context.commentsError}</p>
        ) : (
          <ul>
            {visibleComments(context).map(c => (
              <li key={c.key} data-testid="comment">
                {c.author}: {c.text}
                {c.sending ? " (sending…)" : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
      <form onSubmit={submit(() => send({ type: "comment.post" }))}>
        <input
          data-testid="comment-input"
          aria-label="Comment"
          value={context.commentInput}
          onChange={e => send({ type: "commentInput.change", value: e.target.value })}
        />{" "}
        <button type="submit" data-testid="post">
          post
        </button>
        {errors.post !== null && (
          <p data-testid="post-error" role="alert">
            post error: {errors.post}
          </p>
        )}
      </form>

      <div data-testid="labels" aria-label="Labels">
        {at("labels", "loading") ? (
          <p>loading labels</p>
        ) : at("labels", "failed") ? (
          <p role="alert">labels error: {context.labelsError}</p>
        ) : (
          <ul>
            {visibleLabels(context).map(label => (
              <li key={label}>
                <span data-testid="label">{label}</span>{" "}
                <button type="button" data-testid="remove-label" onClick={() => send({ type: "label.remove", label })}>
                  remove {label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <form onSubmit={submit(() => send({ type: "label.add" }))}>
        <input
          data-testid="label-input"
          aria-label="Label"
          value={context.labelInput}
          onChange={e => send({ type: "labelInput.change", value: e.target.value })}
        />{" "}
        <button type="submit" data-testid="add-label">
          add label
        </button>
        {errors.label !== null && (
          <p data-testid="label-error" role="alert">
            label error: {errors.label}
          </p>
        )}
      </form>
    </section>
  );
}
