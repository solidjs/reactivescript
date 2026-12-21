import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { assign, closeIssue, fetchIssues, type Issue } from "./api.js";
import { IssueView } from "./IssueView";
import { errorMessage } from "./errors";

type Filter = "open" | "closed";

type ListState = { filter: Filter; ok: true; rows: Issue[] } | { filter: Filter; ok: false; message: string };

type Props = {
  setOpenCount: Dispatch<SetStateAction<number | null>>;
  onOpenHelp: (query: string, id: number) => void;
};

export function IssuesPage({ setOpenCount, onOpenHelp }: Props) {
  const [user, setUser] = useState("guest");
  const [filter, setFilter] = useState<Filter>("open");
  const [list, setList] = useState<ListState | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchIssues(filter).then(
      rows => {
        if (!active) return;
        setList({ filter, ok: true, rows });
        if (filter === "open") setOpenCount(rows.length);
      },
      e => {
        if (active) setList({ filter, ok: false, message: errorMessage(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [filter, setOpenCount]);

  // The list answers only for the filter it was asked for; until then it is loading.
  const current = list !== null && list.filter === filter ? list : null;
  const rows = current !== null && current.ok ? current.rows : [];
  const selectedRow = rows.find(r => r.id === selected);

  const patchRow = (id: number, patch: Partial<Issue>) =>
    setList(l => (l !== null && l.ok ? { ...l, rows: l.rows.map(r => (r.id === id ? { ...r, ...patch } : r)) } : l));

  const assignIssue = async (id: number): Promise<string | null> => {
    const prev = rows.find(r => r.id === id)?.assignee ?? null;
    patchRow(id, { assignee: user });
    try {
      const res = await assign(id, user);
      patchRow(id, { assignee: res.assignee });
      return null;
    } catch (e) {
      patchRow(id, { assignee: prev });
      return errorMessage(e);
    }
  };

  const closeAt = async (id: number): Promise<string | null> => {
    const idx = rows.findIndex(r => r.id === id);
    const row = idx >= 0 ? rows[idx] : undefined;
    const leavesOpen = filter === "open" && row !== undefined;
    if (row !== undefined) {
      setList(l => (l !== null && l.ok ? { ...l, rows: l.rows.filter(r => r.id !== id) } : l));
    }
    if (leavesOpen) setOpenCount(c => (c === null ? c : c - 1));
    try {
      await closeIssue(id);
      return null;
    } catch (e) {
      if (row !== undefined) {
        setList(l => {
          if (l === null || !l.ok || l.rows.some(r => r.id === id)) return l;
          const next = [...l.rows];
          next.splice(Math.min(idx, next.length), 0, row);
          return { ...l, rows: next };
        });
      }
      if (leavesOpen) setOpenCount(c => (c === null ? c : c + 1));
      return errorMessage(e);
    }
  };

  const rowAssign = async (id: number) => {
    setRowError(null);
    const err = await assignIssue(id);
    if (err !== null) setRowError(err);
  };

  const rowClose = async (id: number) => {
    setRowError(null);
    const err = await closeAt(id);
    if (err !== null) setRowError(err);
  };

  return (
    <div className="issues">
      <div className="toolbar">
        <label>
          Current user <input data-testid="user" value={user} onChange={e => setUser(e.target.value)} />
        </label>
        <div role="group" aria-label="Filter">
          <button data-testid="filter-open" aria-pressed={filter === "open"} onClick={() => setFilter("open")}>
            Open
          </button>
          <button data-testid="filter-closed" aria-pressed={filter === "closed"} onClick={() => setFilter("closed")}>
            Closed
          </button>
        </div>
      </div>

      <div className="split">
        <section aria-label="Issues">
          <div data-testid="list">
            {current === null ? (
              <p>{`loading ${filter} issues`}</p>
            ) : !current.ok ? (
              <p role="alert">{`list error: ${current.message}`}</p>
            ) : (
              <ul>
                {current.rows.map(r => (
                  <li key={r.id} className="issue-row">
                    <button
                      data-testid="issue"
                      aria-current={r.id === selected}
                      onClick={() => setSelected(r.id)}
                    >
                      {`#${r.id} ${r.title} (${r.assignee ?? "unassigned"})`}
                    </button>
                    <button data-testid="row-assign" onClick={() => void rowAssign(r.id)}>
                      {`assign to ${user}`}
                    </button>
                    {filter === "open" && (
                      <button data-testid="row-close" onClick={() => void rowClose(r.id)}>
                        close
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {rowError !== null && (
            <p data-testid="row-error" role="alert">
              {`row error: ${rowError}`}
            </p>
          )}
        </section>

        {selected === null ? (
          <section data-testid="detail" aria-label="Issue">
            <p>select an issue</p>
          </section>
        ) : (
          <IssueView
            key={selected}
            id={selected}
            user={user}
            rowTitle={selectedRow?.title}
            onPatchRow={patchRow}
            onAssign={assignIssue}
            onClose={closeAt}
            onOpenHelp={onOpenHelp}
          />
        )}
      </div>
    </div>
  );
}
