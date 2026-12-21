import { useSelector } from "@xstate/react";
import type { FormEvent } from "react";
import type { ActorRefFrom } from "xstate";
import type { HelpInput } from "./machines/help";
import { displayLabels, displayTitle, issuesMachine, visibleIssues, type Filter } from "./machines/issues";

type Props = {
  actor: ActorRefFrom<typeof issuesMachine>;
  onOpenRelated: (help: HelpInput) => void;
};

const FILTERS: Filter[] = ["open", "closed"];
const MAX_RELATED = 3;

export function IssuesPage({ actor, onOpenRelated }: Props) {
  const snapshot = useSelector(actor, s => s);
  const ctx = snapshot.context;
  const send = actor.send;
  const rows = visibleIssues(ctx);

  let list;
  if (snapshot.matches({ list: "loading" })) list = <p>{`loading ${ctx.filter} issues`}</p>;
  else if (snapshot.matches({ list: "failed" })) list = <p role="alert">{`list error: ${ctx.listError}`}</p>;
  else
    list = (
      <ul className="rows">
        {(rows ?? []).map(issue => (
          <li key={issue.id} className={issue.id === ctx.selected ? "row selected" : "row"}>
            <button
              type="button"
              className="row-main"
              data-testid="issue"
              aria-pressed={issue.id === ctx.selected}
              onClick={() => send({ type: "issue.select", id: issue.id })}
            >
              {`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`}
            </button>
            <button type="button" data-testid="row-assign" onClick={() => send({ type: "row.assign", id: issue.id })}>
              {`assign to ${ctx.user}`}
            </button>
            {ctx.listFilter === "open" && (
              <button type="button" data-testid="row-close" onClick={() => send({ type: "row.close", id: issue.id })}>
                close
              </button>
            )}
          </li>
        ))}
      </ul>
    );

  const submit = (type: "detail.rename" | "comment.post" | "label.add") => (e: FormEvent) => {
    e.preventDefault();
    send({ type });
  };

  let detail;
  const id = ctx.selected;
  if (id === null) {
    detail = <p>select an issue</p>;
  } else {
    let issue;
    if (snapshot.matches({ detail: { selected: { issue: "loading" } } })) issue = <p>{`loading #${id}`}</p>;
    else if (snapshot.matches({ detail: { selected: { issue: "notFound" } } }))
      issue = <p role="alert">{`detail error: issue #${id} not found`}</p>;
    else if (snapshot.matches({ detail: { selected: { issue: "failed" } } }))
      issue = <p role="alert">{`detail error: ${ctx.detailError}`}</p>;
    else if (ctx.detail)
      issue = (
        <>
          <h2>{`#${ctx.detail.id} ${displayTitle(ctx, ctx.detail)}`}</h2>
          <p className="body">{ctx.detail.body}</p>
        </>
      );

    let related = null;
    if (snapshot.matches({ detail: { selected: { issue: "loaded" } } })) {
      let content;
      if (snapshot.matches({ detail: { selected: { issue: { loaded: "searching" } } } }))
        content = <p>finding related help</p>;
      else if (snapshot.matches({ detail: { selected: { issue: { loaded: "failed" } } } }))
        content = <p>{`related help failed: ${ctx.relatedError}`}</p>;
      else if (ctx.related.length === 0) content = <p>no related help</p>;
      else
        content = (
          <ul>
            {ctx.related.slice(0, MAX_RELATED).map(hit => (
              <li key={hit.id}>
                <button
                  type="button"
                  data-testid="related-hit"
                  onClick={() => onOpenRelated({ query: ctx.relatedQuery, hits: ctx.related, selectedId: hit.id })}
                >
                  {hit.name}
                </button>
              </li>
            ))}
          </ul>
        );
      related = (
        <div data-testid="related" className="block">
          <h3>Related help</h3>
          {content}
        </div>
      );
    }

    let comments;
    if (snapshot.matches({ detail: { selected: { comments: "loading" } } })) comments = <p>loading comments</p>;
    else if (snapshot.matches({ detail: { selected: { comments: "failed" } } }))
      comments = <p role="alert">{`comments error: ${ctx.commentsError}`}</p>;
    else
      comments = (
        <ul>
          {ctx.comments.map((c, i) => (
            <li key={`c${i}`} data-testid="comment">{`${c.author}: ${c.text}`}</li>
          ))}
          {ctx.posts.map(p => (
            <li key={`p${p.seq}`} data-testid="comment" className={p.sending ? "sending" : undefined}>
              {`${p.author}: ${p.text}${p.sending ? " (sending…)" : ""}`}
            </li>
          ))}
        </ul>
      );

    let labels;
    if (snapshot.matches({ detail: { selected: { labels: "loading" } } })) labels = <p>loading labels</p>;
    else if (snapshot.matches({ detail: { selected: { labels: "failed" } } }))
      labels = <p role="alert">{`labels error: ${ctx.labelsError}`}</p>;
    else
      labels = (
        <ul className="labels">
          {displayLabels(ctx).map(label => (
            <li key={label}>
              <span data-testid="label" className="label">{label}</span>
              <button
                type="button"
                data-testid="remove-label"
                onClick={() => send({ type: "label.remove", label })}
              >{`remove ${label}`}</button>
            </li>
          ))}
        </ul>
      );

    detail = (
      <>
        {issue}
        <div className="actions">
          <button type="button" data-testid="retry" onClick={() => send({ type: "detail.retry" })}>
            retry
          </button>
          <button type="button" data-testid="assign" onClick={() => send({ type: "detail.assign" })}>
            {`assign to ${ctx.user}`}
          </button>
          <button type="button" data-testid="close" onClick={() => send({ type: "detail.close" })}>
            close
          </button>
        </div>
        {ctx.assignError && <p role="alert">{ctx.assignError}</p>}
        {ctx.closeError && <p role="alert">{ctx.closeError}</p>}
        <form className="inline" onSubmit={submit("detail.rename")}>
          <input
            data-testid="title-input"
            aria-label="New title"
            placeholder="new title"
            value={ctx.titleInput}
            onChange={e => send({ type: "titleInput.change", value: e.target.value })}
          />
          <button type="submit" data-testid="rename">
            rename
          </button>
        </form>
        {ctx.renameError && <p role="alert">{ctx.renameError}</p>}
        {related}
        <div className="block">
          <h3>Labels</h3>
          <div data-testid="labels">{labels}</div>
          <form className="inline" onSubmit={submit("label.add")}>
            <input
              data-testid="label-input"
              aria-label="Label"
              placeholder="label"
              value={ctx.labelInput}
              onChange={e => send({ type: "labelInput.change", value: e.target.value })}
            />
            <button type="submit" data-testid="add-label">
              add label
            </button>
          </form>
          {ctx.labelError && <p role="alert">{ctx.labelError}</p>}
        </div>
        <div className="block">
          <h3>Comments</h3>
          <div data-testid="comments">{comments}</div>
          <form className="inline" onSubmit={submit("comment.post")}>
            <input
              data-testid="comment-input"
              aria-label="Comment"
              placeholder="comment"
              value={ctx.commentInput}
              onChange={e => send({ type: "commentInput.change", value: e.target.value })}
            />
            <button type="submit" data-testid="post">
              post
            </button>
          </form>
          {ctx.postError && <p role="alert">{ctx.postError}</p>}
        </div>
      </>
    );
  }

  return (
    <div className="issues">
      <section className="pane">
        <div className="toolbar">
          <label>
            User{" "}
            <input data-testid="user" value={ctx.user} onChange={e => send({ type: "user.change", value: e.target.value })} />
          </label>
          {FILTERS.map(f => (
            <button
              key={f}
              type="button"
              data-testid={`filter-${f}`}
              aria-pressed={ctx.filter === f}
              onClick={() => send({ type: "filter.change", filter: f })}
            >
              {f}
            </button>
          ))}
        </div>
        <div data-testid="list">{list}</div>
        {ctx.rowError && (
          <p data-testid="row-error" role="alert">
            {ctx.rowError}
          </p>
        )}
      </section>
      <section className="pane" data-testid="detail">
        {detail}
      </section>
    </div>
  );
}
