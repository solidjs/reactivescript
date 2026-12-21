import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { issuesMachine, pendingTitle, shownIssue, type IssueError } from "./machines/issues";
import { Detail } from "./Detail";

type Props = {
  actor: ActorRefFrom<typeof issuesMachine>;
  /** issues whose close is in flight: they are out of the open list until the server declines */
  closingIds: number[];
  onOpenRelated: (query: string, hitId: number) => void;
};

function errorFor(error: IssueError | null, id: number | null): string | null {
  return error && error.id === id ? error.message : null;
}

export function IssuesPage({ actor, closingIds, onOpenRelated }: Props) {
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;
  const { user, filter, selectedId, ops } = context;
  const detail = snapshot.children.detail;

  const rows = context.issues
    .filter(issue => filter !== "open" || !closingIds.includes(issue.id))
    .map(issue => shownIssue(issue, ops));

  return (
    <section className="issues">
      <label className="field">
        user{" "}
        <input
          data-testid="user"
          value={user}
          onChange={e => actor.send({ type: "user.change", value: e.target.value })}
        />
      </label>

      <div className="filters">
        <button
          type="button"
          data-testid="filter-open"
          aria-pressed={filter === "open"}
          onClick={() => actor.send({ type: "filter.set", filter: "open" })}
        >
          open
        </button>
        <button
          type="button"
          data-testid="filter-closed"
          aria-pressed={filter === "closed"}
          onClick={() => actor.send({ type: "filter.set", filter: "closed" })}
        >
          closed
        </button>
      </div>

      <div className="columns">
        <div data-testid="list" className="list">
          {snapshot.matches({ list: "loading" }) && <p>loading {filter} issues</p>}
          {snapshot.matches({ list: "failed" }) && <p role="alert">list error: {context.listError}</p>}
          {snapshot.matches({ list: "loaded" }) && (
            <ul>
              {rows.map(issue => (
                <li key={issue.id} className={issue.id === selectedId ? "row selected" : "row"}>
                  <span
                    data-testid="issue"
                    role="button"
                    tabIndex={0}
                    onClick={() => actor.send({ type: "issue.select", id: issue.id })}
                    onKeyDown={e => {
                      if (e.key === "Enter" || e.key === " ") actor.send({ type: "issue.select", id: issue.id });
                    }}
                  >
                    #{issue.id} {issue.title} ({issue.assignee ?? "unassigned"})
                  </span>{" "}
                  <button
                    type="button"
                    data-testid="row-assign"
                    onClick={() => actor.send({ type: "issue.assign", id: issue.id, origin: "row" })}
                  >
                    assign to {user}
                  </button>
                  {filter === "open" && (
                    <button
                      type="button"
                      data-testid="row-close"
                      onClick={() => actor.send({ type: "issue.close", id: issue.id, origin: "row" })}
                    >
                      close
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {context.rowError !== null && (
            <p data-testid="row-error" role="alert">
              row error: {context.rowError}
            </p>
          )}
        </div>

        <div data-testid="detail" className="detail">
          {selectedId === null || !detail ? (
            <p>select an issue</p>
          ) : (
            <Detail
              key={selectedId}
              actor={detail}
              user={user}
              pendingTitle={pendingTitle(selectedId, ops)}
              assignError={errorFor(context.assignError, selectedId)}
              renameError={errorFor(context.renameError, selectedId)}
              closeError={errorFor(context.closeError, selectedId)}
              onAssign={() => actor.send({ type: "issue.assign", id: selectedId, origin: "detail" })}
              onRename={title => actor.send({ type: "issue.rename", id: selectedId, title })}
              onClose={() => actor.send({ type: "issue.close", id: selectedId, origin: "detail" })}
              onOpenRelated={onOpenRelated}
            />
          )}
        </div>
      </div>
    </section>
  );
}
