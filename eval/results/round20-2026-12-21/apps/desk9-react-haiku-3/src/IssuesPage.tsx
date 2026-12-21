import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { assign, closeIssue, fetchIssue, fetchIssues, renameIssue } from "./api";
import type { Issue, IssueDetail as IssueData } from "./api";
import type { HelpSeed } from "./HelpPage";
import IssueDetailPane from "./IssueDetailPane";
import type { DetailErrors, DetailState } from "./IssueDetailPane";
import { errorMessage } from "./util";

type Filter = "open" | "closed";

type ListState = { filter: Filter; loading: boolean; error: string | null; items: Issue[] };

type Props = {
  setOpenCount: Dispatch<SetStateAction<number | null>>;
  onOpenHelp: (seed: HelpSeed) => void;
};

const NO_ERRORS: DetailErrors = { assign: null, rename: null, close: null };

function insertAt<T>(items: T[], index: number, item: T): T[] {
  return [...items.slice(0, index), item, ...items.slice(index)];
}

function loadDetail(id: number, setDetail: Dispatch<SetStateAction<DetailState | null>>): void {
  fetchIssue(id).then(
    (issue) =>
      setDetail((d) => {
        if (d === null || d.id !== id) return d;
        return issue === null ? { id, status: "notfound" } : { id, status: "ok", issue };
      }),
    (e: unknown) =>
      setDetail((d) => (d === null || d.id !== id ? d : { id, status: "error", error: errorMessage(e) })),
  );
}

export default function IssuesPage({ setOpenCount, onOpenHelp }: Props) {
  const [user, setUser] = useState("guest");
  const [filter, setFilter] = useState<Filter>("open");
  const [list, setList] = useState<ListState>({ filter: "open", loading: true, error: null, items: [] });
  const [detail, setDetail] = useState<DetailState | null>(null);
  const [errors, setErrors] = useState<DetailErrors>(NO_ERRORS);
  const [rowError, setRowError] = useState<string | null>(null);
  const who = user.trim();

  useEffect(() => {
    let ignore = false;
    fetchIssues(filter).then(
      (items) => {
        if (ignore) return;
        setList({ filter, loading: false, error: null, items });
        if (filter === "open") setOpenCount(items.length);
      },
      (e: unknown) => {
        if (ignore) return;
        setList({ filter, loading: false, error: errorMessage(e), items: [] });
      },
    );
    return () => {
      ignore = true;
    };
  }, [filter, setOpenCount]);

  function mapRow(id: number, change: (i: Issue) => Issue) {
    setList((l) => ({ ...l, items: l.items.map((i) => (i.id === id ? change(i) : i)) }));
  }

  function changeFilter(next: Filter) {
    if (next === filter) return;
    setFilter(next);
    setList({ filter: next, loading: true, error: null, items: [] });
  }

  function select(id: number) {
    if (detail !== null && detail.id === id) return;
    setDetail({ id, status: "loading" });
    setErrors(NO_ERRORS);
    loadDetail(id, setDetail);
  }

  function retry() {
    if (detail === null) return;
    setDetail({ id: detail.id, status: "loading" });
    loadDetail(detail.id, setDetail);
  }

  function assignTo(id: number, from: "detail" | "row") {
    if (who === "") return;
    const previous = list.items.find((i) => i.id === id)?.assignee ?? null;
    if (from === "row") setRowError(null);
    else setErrors((e) => ({ ...e, assign: null }));
    mapRow(id, (i) => ({ ...i, assignee: who }));
    assign(id, who).then(
      (saved) => mapRow(id, (i) => ({ ...i, assignee: saved.assignee })),
      (e: unknown) => {
        mapRow(id, (i) => ({ ...i, assignee: previous }));
        const message = errorMessage(e);
        if (from === "row") setRowError(`row error: ${message}`);
        else setErrors((x) => ({ ...x, assign: `assign error: ${message}` }));
      },
    );
  }

  function rename(issue: IssueData, title: string) {
    const id = issue.id;
    const previous = issue.title;
    setErrors((e) => ({ ...e, rename: null }));
    setDetail((d) => (d !== null && d.id === id && d.status === "ok" ? { ...d, issue: { ...d.issue, title } } : d));
    mapRow(id, (i) => ({ ...i, title }));
    renameIssue(id, title).then(
      () => undefined,
      (e: unknown) => {
        setDetail((d) =>
          d !== null && d.id === id && d.status === "ok" ? { ...d, issue: { ...d.issue, title: previous } } : d,
        );
        mapRow(id, (i) => ({ ...i, title: previous }));
        setErrors((x) => ({ ...x, rename: `rename error: ${errorMessage(e)}` }));
      },
    );
  }

  function close(id: number, from: "detail" | "row") {
    if (from === "row") setRowError(null);
    else setErrors((e) => ({ ...e, close: null }));
    const index = list.filter === "open" ? list.items.findIndex((i) => i.id === id) : -1;
    const row = index === -1 ? null : list.items[index];
    if (row !== null) {
      setList((l) => ({ ...l, items: l.items.filter((i) => i.id !== id) }));
      setOpenCount((c) => (c === null ? c : c - 1));
    }
    closeIssue(id).then(
      () => undefined,
      (e: unknown) => {
        const message = errorMessage(e);
        if (row !== null) {
          setList((l) =>
            l.filter === "open" && !l.loading && !l.items.some((i) => i.id === id)
              ? { ...l, items: insertAt(l.items, Math.min(index, l.items.length), row) }
              : l,
          );
          setOpenCount((c) => (c === null ? c : c + 1));
        }
        if (from === "row") setRowError(`row error: ${message}`);
        else setErrors((x) => ({ ...x, close: `close error: ${message}` }));
      },
    );
  }

  function assignSelected() {
    if (detail !== null) assignTo(detail.id, "detail");
  }

  function renameSelected(title: string) {
    if (detail !== null && detail.status === "ok") rename(detail.issue, title);
  }

  function closeSelected() {
    if (detail !== null) close(detail.id, "detail");
  }

  const openList = list.filter === "open";

  return (
    <div>
      <div>
        <label>
          Current user <input data-testid="user" value={user} onChange={(e) => setUser(e.target.value)} />
        </label>
        <div role="group" aria-label="Filter">
          <button
            type="button"
            data-testid="filter-open"
            aria-pressed={filter === "open"}
            onClick={() => changeFilter("open")}
          >
            open
          </button>
          <button
            type="button"
            data-testid="filter-closed"
            aria-pressed={filter === "closed"}
            onClick={() => changeFilter("closed")}
          >
            closed
          </button>
        </div>
      </div>

      {rowError !== null && <p role="alert" data-testid="row-error">{rowError}</p>}

      <div data-testid="list" aria-live="polite">
        {list.loading && `loading ${list.filter} issues`}
        {!list.loading && list.error !== null && `list error: ${list.error}`}
        {!list.loading && list.error === null && (
          <ul>
            {list.items.map((i) => (
              <li key={i.id}>
                <button type="button" data-testid="issue" onClick={() => select(i.id)}>
                  {`#${i.id} ${i.title} (${i.assignee ?? "unassigned"})`}
                </button>
                <button type="button" data-testid="row-assign" onClick={() => assignTo(i.id, "row")}>
                  {`assign to ${who}`}
                </button>
                {openList && (
                  <button type="button" data-testid="row-close" onClick={() => close(i.id, "row")}>
                    close
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <IssueDetailPane
        key={detail === null ? "none" : detail.id}
        detail={detail}
        user={who}
        errors={errors}
        onRetry={retry}
        onAssign={assignSelected}
        onRename={renameSelected}
        onClose={closeSelected}
        onOpenHelp={onOpenHelp}
      />
    </div>
  );
}
