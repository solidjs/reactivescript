import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { detailMachine, shownLabels } from "./machines/detail";

type Props = {
  actor: ActorRefFrom<typeof detailMachine>;
  user: string;
  /** the title a rename in flight shows, if any */
  pendingTitle: string | null;
  assignError: string | null;
  renameError: string | null;
  closeError: string | null;
  onAssign: () => void;
  onRename: (title: string) => void;
  onClose: () => void;
  onOpenRelated: (query: string, hitId: number) => void;
};

export function Detail(props: Props) {
  const { actor, user } = props;
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;
  const { id } = context;
  const labels = shownLabels(context.labels, context.labelOps);

  return (
    <article>
      {snapshot.matches({ issue: "loading" }) && <p>loading #{id}</p>}
      {snapshot.matches({ issue: "notFound" }) && <p role="alert">detail error: issue #{id} not found</p>}
      {snapshot.matches({ issue: "failed" }) && <p role="alert">detail error: {context.issueError}</p>}
      {snapshot.matches({ issue: "loaded" }) && context.issue && (
        <>
          <h2>
            #{id} {props.pendingTitle ?? context.issue.title}
          </h2>
          <p className="body">{context.issue.body}</p>
        </>
      )}
      <button type="button" data-testid="retry" onClick={() => actor.send({ type: "issue.retry" })}>
        retry
      </button>

      <div className="actions">
        <button type="button" data-testid="assign" onClick={props.onAssign}>
          assign to {user}
        </button>
        {props.assignError !== null && <p role="alert">assign error: {props.assignError}</p>}

        <input
          data-testid="title-input"
          aria-label="new title"
          value={context.titleDraft}
          onChange={e => actor.send({ type: "titleDraft.change", value: e.target.value })}
        />
        <button type="button" data-testid="rename" onClick={() => props.onRename(context.titleDraft)}>
          rename
        </button>
        {props.renameError !== null && <p role="alert">rename error: {props.renameError}</p>}

        <button type="button" data-testid="close" onClick={props.onClose}>
          close
        </button>
        {props.closeError !== null && <p role="alert">close error: {props.closeError}</p>}
      </div>

      {snapshot.matches({ issue: "loaded" }) && (
        <div data-testid="related" className="related">
          {snapshot.matches({ issue: { loaded: "searching" } }) && <p>finding related help</p>}
          {snapshot.matches({ issue: { loaded: "failed" } }) && (
            <p role="alert">related help failed: {context.relatedError}</p>
          )}
          {snapshot.matches({ issue: { loaded: "found" } }) &&
            (context.related.length === 0 ? (
              <p>no related help</p>
            ) : (
              context.related.map(hit => (
                <button
                  type="button"
                  key={hit.id}
                  data-testid="related-hit"
                  onClick={() => props.onOpenRelated(context.relatedQuery, hit.id)}
                >
                  {hit.name}
                </button>
              ))
            ))}
        </div>
      )}

      <div data-testid="labels" className="labels">
        {snapshot.matches({ labels: "loading" }) && <p>loading labels</p>}
        {snapshot.matches({ labels: "failed" }) && <p role="alert">labels error: {context.labelsError}</p>}
        {snapshot.matches({ labels: "loaded" }) && (
          <ul>
            {labels.map(label => (
              <li key={label}>
                <span data-testid="label">{label}</span>{" "}
                <button
                  type="button"
                  data-testid="remove-label"
                  onClick={() => actor.send({ type: "label.remove", label })}
                >
                  remove {label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <input
        data-testid="label-input"
        aria-label="new label"
        value={context.labelDraft}
        onChange={e => actor.send({ type: "labelDraft.change", value: e.target.value })}
      />
      <button type="button" data-testid="add-label" onClick={() => actor.send({ type: "label.add" })}>
        add label
      </button>
      {context.labelError !== null && <p role="alert">label error: {context.labelError}</p>}

      <div data-testid="comments" className="comments">
        {snapshot.matches({ comments: "loading" }) && <p>loading comments</p>}
        {snapshot.matches({ comments: "failed" }) && <p role="alert">comments error: {context.commentsError}</p>}
        <ul>
          {snapshot.matches({ comments: "loaded" }) &&
            context.comments.map((c, i) => (
              <li key={i} data-testid="comment">
                {c.author}: {c.text}
              </li>
            ))}
          {context.pendingComments.map(c => (
            <li key={`pending-${c.opId}`} data-testid="comment">
              {c.author}: {c.text} (sending…)
            </li>
          ))}
        </ul>
      </div>
      <input
        data-testid="comment-input"
        aria-label="comment"
        value={context.commentDraft}
        onChange={e => actor.send({ type: "commentDraft.change", value: e.target.value })}
      />
      <button type="button" data-testid="post" onClick={() => actor.send({ type: "comment.post", author: user })}>
        post
      </button>
      {context.postError !== null && <p role="alert">post error: {context.postError}</p>}
    </article>
  );
}
