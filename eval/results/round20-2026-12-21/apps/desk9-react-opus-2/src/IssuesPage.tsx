import { useEffect, useState } from "react";
import { assign, closeIssue, fetchIssues, renameIssue, type Hit, type Issue } from "./api";
import IssueDetail, { type IssueActions } from "./IssueDetail";
import { applyToRows, type Filter, type Op } from "./ops";
import { errorMessage, nextSeq, type Result } from "./util";

type FilterState = { filter: Filter; req: number };
type ListState = { req: number; result: Result<Issue[]> };
type Selection = { id: number; epoch: number };

type Props = {
  onOpenCount: (n: number) => void;
  onOpenHelp: (query: string, hits: Hit[], hit: Hit) => void;
};

export default function IssuesPage({ onOpenCount, onOpenHelp }: Props) {
  const [user, setUser] = useState("guest");
  const [filter, setFilter] = useState<FilterState>(() => ({ filter: "open", req: nextSeq() }));
  const [list, setList] = useState<ListState | null>(null);
  const [ops, setOps] = useState<Op[]>([]);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const which = filter.filter;
  const req = filter.req;
  useEffect(() => {
    let live = true;
    fetchIssues(which).then(
      data => { if (live) setList({ req, result: { ok: true, data } }); },
      (e: unknown) => { if (live) setList({ req, result: { ok: false, message: errorMessage(e) } }); },
    );
    return () => { live = false; };
  }, [which, req]);

  const current = list && list.req === req ? list.result : null;
  const rows = current && current.ok ? applyToRows(current.data, which, req, ops) : null;
  const openCount = which === "open" && rows ? rows.length : null;

  useEffect(() => {
    if (openCount !== null) onOpenCount(openCount);
  }, [openCount, onOpenCount]);

  const mutate = (op: Op, request: Promise<Op>, onError: (message: string) => void) => {
    setOps(os => [...os, op]);
    request.then(
      accepted => {
        const done = nextSeq();
        setOps(os => os.map(o => (o.seq === op.seq ? { ...accepted, done } : o)));
      },
      (e: unknown) => {
        setOps(os => os.filter(o => o.seq !== op.seq));
        onError(errorMessage(e));
      },
    );
  };

  const actions: IssueActions = {
    assign(id, onError) {
      const op = { seq: nextSeq(), id, done: null, kind: "assign" as const, assignee: user };
      mutate(op, assign(id, user).then(a => ({ ...op, assignee: a.assignee })), onError);
    },
    rename(id, title, onError) {
      const op = { seq: nextSeq(), id, done: null, kind: "rename" as const, title };
      mutate(op, renameIssue(id, title).then(r => ({ ...op, title: r.title })), onError);
    },
    close(id, onError) {
      const op = { seq: nextSeq(), id, done: null, kind: "close" as const };
      mutate(op, closeIssue(id).then(() => op), onError);
    },
  };

  const rowAction = (act: (onError: (m: string) => void) => void) => {
    setRowError(null);
    act(m => setRowError(m));
  };

  const pickFilter = (f: Filter) => {
    if (f !== which) setFilter({ filter: f, req: nextSeq() });
  };

  const select = (id: number) => {
    if (selected?.id !== id) setSelected({ id, epoch: nextSeq() });
  };

  return (
    <section className="page issues">
      <div className="toolbar">
        <label>
          Current user <input data-testid="user" value={user} onChange={e => setUser(e.target.value)} />
        </label>{" "}
        <span role="group" aria-label="Filter">
          <button data-testid="filter-open" aria-pressed={which === "open"} onClick={() => pickFilter("open")}>open</button>{" "}
          <button data-testid="filter-closed" aria-pressed={which === "closed"} onClick={() => pickFilter("closed")}>closed</button>
        </span>
      </div>
      {rowError !== null && <p data-testid="row-error" className="error" role="alert">row error: {rowError}</p>}
      <div className="columns">
        <div data-testid="list" className="list">
          {current === null ? (
            <p className="muted">loading {which} issues</p>
          ) : !current.ok ? (
            <p className="error">list error: {current.message}</p>
          ) : (
            <ul>
              {(rows ?? []).map(issue => (
                <li key={issue.id} className={selected?.id === issue.id ? "row selected" : "row"}>
                  <button data-testid="issue" className="link" aria-current={selected?.id === issue.id} onClick={() => select(issue.id)}>
                    #{issue.id} {issue.title} ({issue.assignee ?? "unassigned"})
                  </button>{" "}
                  <button data-testid="row-assign" onClick={() => rowAction(onError => actions.assign(issue.id, onError))}>
                    assign to {user}
                  </button>
                  {which === "open" && (
                    <>
                      {" "}
                      <button data-testid="row-close" onClick={() => rowAction(onError => actions.close(issue.id, onError))}>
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
            <p className="muted">select an issue</p>
          ) : (
            <IssueDetail key={selected.epoch} id={selected.id} user={user} ops={ops} actions={actions} onOpenHelp={onOpenHelp} />
          )}
        </div>
      </div>
    </section>
  );
}
