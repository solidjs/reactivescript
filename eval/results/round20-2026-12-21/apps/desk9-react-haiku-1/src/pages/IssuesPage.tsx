import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { assign, closeIssue, fetchIssues, renameIssue, type Issue } from "../api";
import { errorMessage } from "../util";
import { DetailPanel } from "./DetailPanel";
import type { HelpSeed } from "./HelpPage";

type Filter = "open" | "closed";

/** Changes made on this page that the list and detail show ahead of, or in place of, the loaded answers. */
type Patch = { assignee?: string | null; title?: string; closed?: boolean };

type ListState = { filter: Filter; issues?: Issue[]; error?: string };

function view(issue: Issue, patch: Patch | undefined): Issue {
  return {
    id: issue.id,
    title: patch?.title ?? issue.title,
    assignee: patch?.assignee !== undefined ? patch.assignee : issue.assignee,
  };
}

export function IssuesPage({
  setOpenCount,
  onOpenHelp,
}: {
  setOpenCount: Dispatch<SetStateAction<number | null>>;
  onOpenHelp: (seed: HelpSeed) => void;
}) {
  const [filter, setFilter] = useState<Filter>("open");
  const [user, setUser] = useState("guest");
  const [list, setList] = useState<ListState | null>(null);
  const [patches, setPatches] = useState<Record<number, Patch>>({});
  const [selected, setSelected] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  // Issues this page has closed (or is closing), read when an open list answers.
  const closedRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    let live = true;
    fetchIssues(filter).then(
      issues => {
        if (!live) return;
        setList({ filter, issues });
        if (filter === "open") {
          setOpenCount(issues.filter(i => !closedRef.current.has(i.id)).length);
        }
      },
      e => {
        if (live) setList({ filter, error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [filter, setOpenCount]);

  const current = list !== null && list.filter === filter ? list : null;
  const issues = current?.issues ? current.issues.map(i => view(i, patches[i.id])) : null;
  const visible = issues && filter === "open" ? issues.filter(i => !patches[i.id]?.closed) : issues;
  const selectedIssue = issues?.find(i => i.id === selected);

  function changeFilter(next: Filter) {
    if (next === filter) return;
    setFilter(next);
    setList(null);
  }

  function patchIssue(id: number, p: Patch) {
    setPatches(prev => ({ ...prev, [id]: { ...prev[id], ...p } }));
  }

  async function assignTo(id: number, who: string, previous: string | null) {
    patchIssue(id, { assignee: who });
    try {
      const r = await assign(id, who);
      patchIssue(id, { assignee: r.assignee });
    } catch (e) {
      setPatches(prev =>
        prev[id]?.assignee === who ? { ...prev, [id]: { ...prev[id], assignee: previous } } : prev,
      );
      throw e;
    }
  }

  async function renameTo(id: number, title: string, previous: string) {
    patchIssue(id, { title });
    try {
      const r = await renameIssue(id, title);
      patchIssue(id, { title: r.title });
    } catch (e) {
      setPatches(prev =>
        prev[id]?.title === title ? { ...prev, [id]: { ...prev[id], title: previous } } : prev,
      );
      throw e;
    }
  }

  async function closeNow(id: number) {
    if (closedRef.current.has(id)) return;
    const onOpen = filter === "open";
    closedRef.current.add(id);
    if (onOpen) setOpenCount(c => (c === null ? c : c - 1));
    patchIssue(id, { closed: true });
    try {
      await closeIssue(id);
    } catch (e) {
      closedRef.current.delete(id);
      if (onOpen) setOpenCount(c => (c === null ? c : c + 1));
      setPatches(prev => (prev[id]?.closed ? { ...prev, [id]: { ...prev[id], closed: false } } : prev));
      throw e;
    }
  }

  async function rowAssign(issue: Issue) {
    setRowError(null);
    try {
      await assignTo(issue.id, user, issue.assignee);
    } catch (e) {
      setRowError(errorMessage(e));
    }
  }

  async function rowClose(id: number) {
    setRowError(null);
    try {
      await closeNow(id);
    } catch (e) {
      setRowError(errorMessage(e));
    }
  }

  return (
    <section className="issues">
      <div className="toolbar">
        <label>
          Current user
          <input data-testid="user" value={user} onChange={e => setUser(e.target.value)} />
        </label>
        <div role="group" aria-label="Filter">
          <button
            type="button"
            data-testid="filter-open"
            aria-pressed={filter === "open"}
            onClick={() => changeFilter("open")}
          >
            Open
          </button>
          <button
            type="button"
            data-testid="filter-closed"
            aria-pressed={filter === "closed"}
            onClick={() => changeFilter("closed")}
          >
            Closed
          </button>
        </div>
      </div>

      <div className="columns">
        <div>
          {rowError !== null && <p role="alert" data-testid="row-error">{`row error: ${rowError}`}</p>}
          <div data-testid="list">
            {current === null && `loading ${filter} issues`}
            {current !== null && current.error !== undefined && `list error: ${current.error}`}
            {visible !== null && (
              <ul>
                {visible.map(i => (
                  <li key={i.id}>
                    <button type="button" data-testid="issue" onClick={() => setSelected(i.id)}>
                      {`#${i.id} ${i.title} (${i.assignee ?? "unassigned"})`}
                    </button>
                    <button type="button" data-testid="row-assign" onClick={() => rowAssign(i)}>
                      {`assign to ${user}`}
                    </button>
                    {filter === "open" && (
                      <button type="button" data-testid="row-close" onClick={() => rowClose(i.id)}>
                        close
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div data-testid="detail">
          {selected === null ? (
            "select an issue"
          ) : (
            <DetailPanel
              key={selected}
              id={selected}
              user={user}
              patchedTitle={patches[selected]?.title}
              listTitle={selectedIssue?.title}
              listAssignee={selectedIssue?.assignee}
              onAssign={assignTo}
              onRename={renameTo}
              onClose={closeNow}
              onOpenHelp={onOpenHelp}
            />
          )}
        </div>
      </div>
    </section>
  );
}
