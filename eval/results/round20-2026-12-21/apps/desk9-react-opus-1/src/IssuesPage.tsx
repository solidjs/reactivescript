import { useCallback, useEffect, useState } from "react";
import * as api from "./api.js";
import { errMsg, useAsync } from "./async";
import { applyOps, sendOp, type Filter, type IssueOp, type OpKind } from "./issueOps";
import { IssueDetail } from "./IssueDetail";
import type { HelpInit } from "./HelpPage";

export function IssuesPage({
  onCount,
  onOpenHelp,
}: {
  onCount: (n: number) => void;
  onOpenHelp: (init: HelpInit) => void;
}) {
  const [user, setUser] = useState("guest");
  const [view, setView] = useState<{ filter: Filter; gen: number }>({ filter: "open", gen: 0 });
  const [selected, setSelected] = useState<number | null>(null);
  const [ops, setOps] = useState<IssueOp[]>([]);
  const [rowError, setRowError] = useState<string | null>(null);

  const list = useAsync(api.fetchIssues, view.filter, view.gen);
  const rows = list !== null && list.status === "ok" ? applyOps(list.data, list.tick, ops, view.filter) : null;
  const openCount = view.filter === "open" && rows !== null ? rows.length : null;

  useEffect(() => {
    if (openCount !== null) onCount(openCount);
  }, [openCount, onCount]);

  const runOp = useCallback((id: number, kind: OpKind, value: string) => sendOp(setOps, id, kind, value), []);

  const setFilter = (filter: Filter) => {
    if (filter === view.filter) return;
    setView(v => ({ filter, gen: v.gen + 1 }));
  };

  const rowAction = (id: number, kind: "assign" | "close") => {
    if (kind === "assign" && user.trim() === "") return;
    setRowError(null);
    runOp(id, kind, kind === "assign" ? user : "").catch((e: unknown) => setRowError(errMsg(e)));
  };

  return (
    <div className="issues">
      <div className="toolbar">
        <label>
          User{" "}
          <input data-testid="user" value={user} onChange={e => setUser(e.target.value)} />
        </label>
        <div className="filters" role="group" aria-label="Filter">
          <button
            data-testid="filter-open"
            aria-pressed={view.filter === "open"}
            onClick={() => setFilter("open")}
          >
            Open
          </button>
          <button
            data-testid="filter-closed"
            aria-pressed={view.filter === "closed"}
            onClick={() => setFilter("closed")}
          >
            Closed
          </button>
        </div>
      </div>
      {rowError !== null && (
        <div data-testid="row-error" className="error" role="alert">
          row error: {rowError}
        </div>
      )}
      <div className="columns">
        <div data-testid="list" className="list" aria-busy={list?.status === "loading"}>
          {list === null || list.status === "loading" ? (
            <p>loading {view.filter} issues</p>
          ) : list.status === "error" ? (
            <p className="error">list error: {list.error}</p>
          ) : rows !== null && rows.length === 0 ? (
            <p>no {view.filter} issues</p>
          ) : (
            <ul>
              {rows?.map(issue => (
                <li key={issue.id} className={issue.id === selected ? "selected" : undefined}>
                  <span
                    data-testid="issue"
                    role="button"
                    tabIndex={0}
                    aria-current={issue.id === selected ? "true" : undefined}
                    onClick={() => setSelected(issue.id)}
                    onKeyDown={e => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelected(issue.id);
                      }
                    }}
                  >
                    {`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`}
                  </span>{" "}
                  <button data-testid="row-assign" onClick={() => rowAction(issue.id, "assign")}>
                    {`assign to ${user}`}
                  </button>
                  {view.filter === "open" && (
                    <>
                      {" "}
                      <button data-testid="row-close" onClick={() => rowAction(issue.id, "close")}>
                        close
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div data-testid="detail" className="detail">
          {selected === null ? (
            <p>select an issue</p>
          ) : (
            <IssueDetail
              key={selected}
              id={selected}
              user={user}
              ops={ops}
              runOp={runOp}
              onOpenHelp={onOpenHelp}
            />
          )}
        </div>
      </div>
    </div>
  );
}
