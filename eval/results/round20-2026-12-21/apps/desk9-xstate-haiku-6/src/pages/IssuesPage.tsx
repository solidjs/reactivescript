import { useState } from "react";
import { useMachine } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { deskMachine } from "../machines/desk";
import type { openCountMachine } from "../machines/openCount";
import {
  issuesMachine,
  visibleIssues,
  type IssuesEvent,
  type IssuesSnapshot,
} from "../machines/issues";

type Props = {
  desk: ActorRefFrom<typeof deskMachine>;
  counter: ActorRefFrom<typeof openCountMachine>;
};

const DETAIL_PHASES = ["loading", "shown", "notFound", "failed"] as const;
const COMMENTS_PHASES = ["loading", "loaded", "failed"] as const;
const LABELS_PHASES = ["loading", "loaded", "failed"] as const;
const RELATED_PHASES = ["idle", "searching", "loaded", "failed"] as const;

export function IssuesPage({ desk, counter }: Props) {
  const [state, send] = useMachine(issuesMachine, { input: { counter } });
  const { user, filter, listError, rowError, selectedId } = state.context;
  const listPhase = state.matches({ list: { session: "loaded" } })
    ? "loaded"
    : state.matches({ list: { session: "failed" } })
      ? "failed"
      : "loading";
  const rows = visibleIssues(state.context);

  return (
    <div className="issues">
      <div className="toolbar">
        <label>
          Current user
          <input
            data-testid="user"
            value={user}
            onChange={(e) => send({ type: "SET_USER", user: e.target.value })}
          />
        </label>
        <div role="group" aria-label="Filter">
          <button
            type="button"
            data-testid="filter-open"
            aria-pressed={filter === "open"}
            onClick={() => send({ type: "FILTER", filter: "open" })}
          >
            Open
          </button>
          <button
            type="button"
            data-testid="filter-closed"
            aria-pressed={filter === "closed"}
            onClick={() => send({ type: "FILTER", filter: "closed" })}
          >
            Closed
          </button>
        </div>
      </div>

      <div className="split">
        <section aria-label="Issues">
          <div data-testid="list">
            {listPhase === "loading" && <p>{`loading ${filter} issues`}</p>}
            {listPhase === "failed" && <p>{`list error: ${listError}`}</p>}
            {listPhase === "loaded" && (
              <ul>
                {rows.map((issue) => (
                  <li key={issue.id}>
                    <button
                      type="button"
                      data-testid="issue"
                      onClick={() => send({ type: "SELECT", id: issue.id })}
                    >
                      {`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`}
                    </button>
                    <button
                      type="button"
                      data-testid="row-assign"
                      onClick={() => send({ type: "ROW_ASSIGN", id: issue.id })}
                    >
                      {`assign to ${user}`}
                    </button>
                    {filter === "open" && (
                      <button
                        type="button"
                        data-testid="row-close"
                        onClick={() => send({ type: "ROW_CLOSE", id: issue.id })}
                      >
                        close
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {rowError && (
            <p data-testid="row-error" role="alert">
              {`row error: ${rowError}`}
            </p>
          )}
        </section>

        <section data-testid="detail" aria-live="polite" aria-label="Selected issue">
          {selectedId === 0 ? (
            <p>select an issue</p>
          ) : (
            <IssueDetail key={selectedId} state={state} send={send} desk={desk} />
          )}
        </section>
      </div>
    </div>
  );
}

type DetailProps = {
  state: IssuesSnapshot;
  send: (event: IssuesEvent) => void;
  desk: ActorRefFrom<typeof deskMachine>;
};

/** one selected issue; remounted (and its drafts cleared) when another is selected */
function IssueDetail({ state, send, desk }: DetailProps) {
  const ctx = state.context;
  const id = ctx.selectedId;
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [label, setLabel] = useState("");

  const detail =
    DETAIL_PHASES.find((p) => state.matches({ selection: { box: { selected: { detail: { session: p } } } } })) ??
    "loading";
  const commentsPhase =
    COMMENTS_PHASES.find((p) => state.matches({ selection: { box: { selected: { comments: p } } } })) ?? "loading";
  const labelsPhase =
    LABELS_PHASES.find((p) => state.matches({ selection: { box: { selected: { labels: p } } } })) ?? "loading";
  const relatedPhase =
    RELATED_PHASES.find((p) => state.matches({ selection: { box: { selected: { related: p } } } })) ?? "idle";
  const issue = ctx.issue;

  return (
    <>
      {detail === "loading" && <p>{`loading #${id}`}</p>}
      {detail === "shown" && issue && (
        <>
          <h2>{`#${issue.id} ${issue.title}`}</h2>
          <p>{issue.body}</p>
        </>
      )}
      {detail === "notFound" && <p data-testid="detail-error">{`detail error: issue #${id} not found`}</p>}
      {detail === "failed" && <p data-testid="detail-error">{`detail error: ${ctx.errors.detail}`}</p>}
      <button type="button" data-testid="retry" onClick={() => send({ type: "RETRY" })}>
        retry
      </button>

      <div>
        <button type="button" data-testid="assign" onClick={() => send({ type: "ASSIGN" })}>
          {`assign to ${ctx.user}`}
        </button>
        {ctx.errors.assign && <p data-testid="assign-error">{ctx.errors.assign}</p>}
      </div>

      <div>
        <input
          data-testid="title-input"
          aria-label="New title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="button" data-testid="rename" onClick={() => send({ type: "RENAME", title })}>
          rename
        </button>
        {ctx.errors.rename && <p data-testid="rename-error">{`rename error: ${ctx.errors.rename}`}</p>}
      </div>

      <div>
        <button type="button" data-testid="close" onClick={() => send({ type: "CLOSE" })}>
          close
        </button>
        {ctx.errors.close && <p data-testid="close-error">{`close error: ${ctx.errors.close}`}</p>}
      </div>

      <section data-testid="comments" aria-label="Comments">
        {commentsPhase === "loading" && <p>loading comments</p>}
        {commentsPhase === "failed" && (
          <p data-testid="comments-error">{`comments error: ${ctx.errors.commentsLoad}`}</p>
        )}
        <ul>
          {ctx.comments.map((c) => (
            <li key={c.key} data-testid="comment">
              {`${c.author}: ${c.text}${c.pending ? " (sending…)" : ""}`}
            </li>
          ))}
        </ul>
        <input
          data-testid="comment-input"
          aria-label="Comment"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
        <button
          type="button"
          data-testid="post"
          onClick={() => {
            if (comment.trim() === "") return;
            send({ type: "POST", text: comment });
            setComment("");
          }}
        >
          post
        </button>
        {ctx.errors.post && <p data-testid="post-error">{`post error: ${ctx.errors.post}`}</p>}
      </section>

      <section data-testid="labels" aria-label="Labels">
        {labelsPhase === "loading" && <p>loading labels</p>}
        {labelsPhase === "failed" && (
          <p data-testid="labels-error">{`labels error: ${ctx.errors.labelsLoad}`}</p>
        )}
        <ul>
          {ctx.labels.map((l) => (
            <li key={l}>
              <span data-testid="label">{l}</span>
              <button
                type="button"
                data-testid="remove-label"
                onClick={() => send({ type: "REMOVE_LABEL", label: l })}
              >
                {`remove ${l}`}
              </button>
            </li>
          ))}
        </ul>
        <input
          data-testid="label-input"
          aria-label="Label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <button
          type="button"
          data-testid="add-label"
          onClick={() => {
            const next = label.trim();
            if (next === "" || ctx.labels.includes(next)) return;
            send({ type: "ADD_LABEL", label: next });
            setLabel("");
          }}
        >
          add label
        </button>
        {ctx.errors.label && <p data-testid="label-error">{`label error: ${ctx.errors.label}`}</p>}
      </section>

      {issue && (
        <section data-testid="related" aria-label="Related help">
          {(relatedPhase === "idle" || relatedPhase === "searching") && <p>finding related help</p>}
          {relatedPhase === "failed" && (
            <p data-testid="related-error">{`related help failed: ${ctx.errors.related}`}</p>
          )}
          {relatedPhase === "loaded" && ctx.related.length === 0 && <p>no related help</p>}
          {relatedPhase === "loaded" &&
            ctx.related.map((hit) => (
              <button
                key={hit.id}
                type="button"
                data-testid="related-hit"
                onClick={() =>
                  desk.send({ type: "OPEN_HELP", seed: { query: issue.title, hit } })
                }
              >
                {hit.name}
              </button>
            ))}
        </section>
      )}
    </>
  );
}
