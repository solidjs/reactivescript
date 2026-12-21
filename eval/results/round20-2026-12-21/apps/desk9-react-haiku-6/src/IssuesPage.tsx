import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchIssues } from "./api.js";
import type { Issue } from "./api.js";
import { IssueDetail } from "./IssueDetail";
import { assignIssue, closeOpenIssue } from "./issueActions";
import { messageOf } from "./util";
import type { OpenHelp } from "./util";

type Filter = "open" | "closed";

type Props = {
  onOpenHelp: (help: OpenHelp) => void;
  onOpenCountLoaded: (count: number) => void;
  adjustOpenCount: (delta: number) => void;
};

function rowText(issue: Issue): string {
  return `#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`;
}

export function IssuesPage({ onOpenHelp, onOpenCountLoaded, adjustOpenCount }: Props) {
  const qc = useQueryClient();
  const [user, setUser] = useState("guest");
  const [filter, setFilter] = useState<Filter>("open");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const issues = useQuery({
    queryKey: ["issues", filter],
    queryFn: async () => {
      const found = await fetchIssues(filter);
      if (filter === "open") onOpenCountLoaded(found.length);
      return found;
    },
  });

  function rowAssign(id: number) {
    setRowError(null);
    assignIssue(qc, id, user).catch((error: unknown) => setRowError(`row error: ${messageOf(error)}`));
  }

  function rowClose(id: number) {
    setRowError(null);
    closeOpenIssue(qc, id, adjustOpenCount).catch((error: unknown) =>
      setRowError(`row error: ${messageOf(error)}`),
    );
  }

  return (
    <div className="issues-page">
      <label>
        Current user <input data-testid="user" value={user} onChange={e => setUser(e.target.value)} />
      </label>

      <div role="group" aria-label="Filter">
        <button
          type="button"
          data-testid="filter-open"
          aria-pressed={filter === "open"}
          onClick={() => setFilter("open")}
        >
          Open
        </button>
        <button
          type="button"
          data-testid="filter-closed"
          aria-pressed={filter === "closed"}
          onClick={() => setFilter("closed")}
        >
          Closed
        </button>
      </div>

      <section data-testid="list" aria-label="Issues">
        {issues.isPending && <p>{`loading ${filter} issues`}</p>}
        {issues.isError && <p>{`list error: ${messageOf(issues.error)}`}</p>}
        {issues.isSuccess && (
          <ul>
            {issues.data.map(issue => (
              <li key={issue.id}>
                <button type="button" data-testid="issue" onClick={() => setSelectedId(issue.id)}>
                  {rowText(issue)}
                </button>
                <button type="button" data-testid="row-assign" onClick={() => rowAssign(issue.id)}>
                  {`assign to ${user}`}
                </button>
                {filter === "open" && (
                  <button type="button" data-testid="row-close" onClick={() => rowClose(issue.id)}>
                    close
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {rowError !== null && (
        <p data-testid="row-error" role="alert">
          {rowError}
        </p>
      )}

      {selectedId === null ? (
        <section data-testid="detail" aria-label="Detail">
          <p>select an issue</p>
        </section>
      ) : (
        <IssueDetail
          key={selectedId}
          id={selectedId}
          user={user}
          onOpenHelp={onOpenHelp}
          adjustOpenCount={adjustOpenCount}
        />
      )}
    </div>
  );
}
