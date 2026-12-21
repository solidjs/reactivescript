import { useEffect, useRef, useState } from "react";
import { assign, closeIssue, fetchIssues, renameIssue, type Issue } from "./api.js";
import type { HelpSeed } from "./HelpPage";
import { IssueDetailView } from "./IssueDetailView";
import { messageOf, type Load } from "./util";

type Filter = "open" | "closed";
/** what the page shows for an issue after the user changed it, ahead of or in place of the list */
type Patch = { title?: string; assignee?: string | null };

type Props = {
  onOpenLoaded: (count: number) => void;
  onCountChange: (delta: number) => void;
  onOpenHelp: (seed: HelpSeed) => void;
};

export function IssuesPage({ onOpenLoaded, onCountChange, onOpenHelp }: Props) {
  const [user, setUser] = useState("guest");
  const [filter, setFilter] = useState<Filter>("open");
  const [list, setList] = useState<Load<Issue[]>>({ status: "loading" });
  const [selected, setSelected] = useState<number | null>(null);
  const [patches, setPatches] = useState<Partial<Record<number, Patch>>>({});
  // issues closed by the user in this page (pending or accepted); hidden from the open list
  const [closed, setClosed] = useState<ReadonlySet<number>>(() => new Set());
  const closedRef = useRef<ReadonlySet<number>>(new Set());
  const [rowError, setRowError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchIssues(filter).then(
      items => {
        if (!live) return;
        setList({ status: "ok", value: items });
        if (filter === "open") {
          onOpenLoaded(items.filter(i => !closedRef.current.has(i.id)).length);
        }
      },
      e => {
        if (live) setList({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [filter, onOpenLoaded]);

  function chooseFilter(next: Filter) {
    if (next === filter) return;
    setFilter(next);
    setList({ status: "loading" });
  }

  function setClosedId(id: number, isClosed: boolean) {
    const next = new Set(closedRef.current);
    if (isClosed) next.add(id);
    else next.delete(id);
    closedRef.current = next;
    setClosed(next);
  }

  function patchIssue(id: number, p: Patch) {
    setPatches(prev => ({ ...prev, [id]: { ...prev[id], ...p } }));
  }

  const allRows = list.status === "ok" ? list.value : [];
  const rows = allRows.filter(i => filter === "closed" || !closed.has(i.id));

  function titleOf(i: Issue): string {
    return patches[i.id]?.title ?? i.title;
  }

  function assigneeOf(i: Issue): string | null {
    const p = patches[i.id];
    return p && p.assignee !== undefined ? p.assignee : i.assignee;
  }

  // Each action returns the server's message when it declined, or null when it did not.
  async function doAssign(id: number, name: string): Promise<string | null> {
    const row = allRows.find(i => i.id === id);
    const before = row ? assigneeOf(row) : null;
    patchIssue(id, { assignee: name });
    try {
      const done = await assign(id, name);
      patchIssue(id, { assignee: done.assignee });
      return null;
    } catch (e) {
      patchIssue(id, { assignee: before });
      return messageOf(e);
    }
  }

  async function doRename(id: number, title: string): Promise<string | null> {
    const row = allRows.find(i => i.id === id);
    const before = patches[id]?.title ?? row?.title;
    patchIssue(id, { title });
    try {
      const done = await renameIssue(id, title);
      patchIssue(id, { title: done.title });
      return null;
    } catch (e) {
      patchIssue(id, { title: before });
      return messageOf(e);
    }
  }

  async function doClose(id: number): Promise<string | null> {
    // the open count follows the rows the open list shows
    const wasShown =
      filter === "open" && allRows.some(i => i.id === id) && !closedRef.current.has(id);
    setClosedId(id, true);
    if (wasShown) onCountChange(-1);
    try {
      await closeIssue(id);
      return null;
    } catch (e) {
      setClosedId(id, false);
      if (wasShown) onCountChange(1);
      return messageOf(e);
    }
  }

  async function assignRow(id: number) {
    setRowError(null);
    const err = await doAssign(id, user);
    if (err !== null) setRowError(`row error: ${err}`);
  }

  async function closeRow(id: number) {
    setRowError(null);
    const err = await doClose(id);
    if (err !== null) setRowError(`row error: ${err}`);
  }

  return (
    <div>
      <label>
        Current user{" "}
        <input data-testid="user" value={user} onChange={e => setUser(e.target.value)} />
      </label>

      <div>
        <button
          type="button"
          data-testid="filter-open"
          aria-pressed={filter === "open"}
          onClick={() => chooseFilter("open")}
        >
          Open
        </button>
        <button
          type="button"
          data-testid="filter-closed"
          aria-pressed={filter === "closed"}
          onClick={() => chooseFilter("closed")}
        >
          Closed
        </button>
      </div>

      <div data-testid="list">
        {list.status === "loading" && `loading ${filter} issues`}
        {list.status === "error" && `list error: ${list.message}`}
        {list.status === "ok" && (
          <ul>
            {rows.map(i => (
              <li key={i.id}>
                <button
                  type="button"
                  data-testid="issue"
                  aria-current={selected === i.id ? "true" : undefined}
                  onClick={() => setSelected(i.id)}
                >
                  {`#${i.id} ${titleOf(i)} (${assigneeOf(i) ?? "unassigned"})`}
                </button>
                <button type="button" data-testid="row-assign" onClick={() => void assignRow(i.id)}>
                  {`assign to ${user}`}
                </button>
                {filter === "open" && (
                  <button type="button" data-testid="row-close" onClick={() => void closeRow(i.id)}>
                    close
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {rowError !== null && <p data-testid="row-error">{rowError}</p>}

      {selected === null ? (
        <section data-testid="detail">
          <p>select an issue</p>
        </section>
      ) : (
        <IssueDetailView
          key={selected}
          id={selected}
          user={user}
          titleOverride={patches[selected]?.title}
          onAssign={doAssign}
          onRename={doRename}
          onClose={doClose}
          onOpenHelp={onOpenHelp}
        />
      )}
    </div>
  );
}
