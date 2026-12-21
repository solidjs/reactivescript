import { useEffect, useState } from "react";
import * as api from "./api.js";
import type { Comment, Issue, IssueDetail, Hit } from "./api.js";
import { errorMessage, tick, useFetch } from "./useFetch";

type Filter = "open" | "closed";

/** An optimistic change to an issue. `doneAt` is set when the server accepted it. */
type IssueOp =
  | { seq: number; doneAt?: number; kind: "assign"; id: number; user: string }
  | { seq: number; doneAt?: number; kind: "rename"; id: number; title: string }
  | { seq: number; doneAt?: number; kind: "close"; id: number };

type PostOp = { seq: number; doneAt?: number; issueId: number; author: string; text: string };
type LabelOp = { seq: number; doneAt?: number; issueId: number; kind: "add" | "remove"; label: string };

type DetailErrors = {
  id: number | null;
  assign?: string;
  rename?: string;
  close?: string;
  post?: string;
  label?: string;
};

/** An op counts against data loaded at `startedAt` while pending, or when settled after that load started. */
const active = (op: { doneAt?: number }, startedAt: number) => op.doneAt === undefined || op.doneAt > startedAt;

const fetchIssues = (f: Filter) => api.fetchIssues(f);
const fetchIssue = (id: number) => api.fetchIssue(id);
const fetchComments = (id: number) => api.fetchComments(id);
const fetchLabels = (id: number) => api.fetchLabels(id);
const searchHelp = (q: string) => api.search(q);

function applyIssueOps(base: Issue[], startedAt: number, ops: IssueOp[], filter: Filter): Issue[] {
  let rows = base;
  for (const op of ops) {
    if (!active(op, startedAt)) continue;
    if (op.kind === "close") {
      if (filter === "open") rows = rows.filter(r => r.id !== op.id);
    } else if (op.kind === "assign") {
      rows = rows.map(r => (r.id === op.id ? { ...r, assignee: op.user } : r));
    } else {
      rows = rows.map(r => (r.id === op.id ? { ...r, title: op.title } : r));
    }
  }
  return rows;
}

function applyTitle(detail: IssueDetail, startedAt: number, ops: IssueOp[]): string {
  let title = detail.title;
  for (const op of ops) {
    if (op.kind === "rename" && op.id === detail.id && active(op, startedAt)) title = op.title;
  }
  return title;
}

function applyLabels(base: string[], startedAt: number, ops: LabelOp[], issueId: number): string[] {
  let labels = base;
  for (const op of ops) {
    if (op.issueId !== issueId || !active(op, startedAt)) continue;
    if (op.kind === "add") {
      if (!labels.includes(op.label)) labels = [...labels, op.label];
    } else {
      labels = labels.filter(l => l !== op.label);
    }
  }
  return labels;
}

type Props = {
  /** reports the number of open rows on screen, or null when the open list is not on screen */
  onOpenCount: (n: number | null) => void;
  /** a close of a counted open issue was declined */
  onCloseDeclined: () => void;
  onOpenHelp: (query: string, hit: Hit) => void;
};

export default function IssuesPage({ onOpenCount, onCloseDeclined, onOpenHelp }: Props) {
  const [user, setUser] = useState("guest");
  const [filter, setFilter] = useState<Filter>("open");
  const [filterEpoch, setFilterEpoch] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [selectEpoch, setSelectEpoch] = useState(0);
  const [ops, setOps] = useState<IssueOp[]>([]);
  const [posts, setPosts] = useState<PostOp[]>([]);
  const [labelOps, setLabelOps] = useState<LabelOp[]>([]);
  const [errors, setErrors] = useState<DetailErrors>({ id: null });
  const [rowError, setRowError] = useState<string | null>(null);
  const [titleInput, setTitleInput] = useState("");
  const [commentInput, setCommentInput] = useState("");
  const [labelInput, setLabelInput] = useState("");

  const list = useFetch(fetchIssues, filter, filterEpoch);
  const detail = useFetch(fetchIssue, selected, selectEpoch);
  const comments = useFetch(fetchComments, selected, selectEpoch);
  const labels = useFetch(fetchLabels, selected, selectEpoch);

  const rows = list.state.status === "ok" ? applyIssueOps(list.state.data, list.state.startedAt, ops, filter) : null;
  const openCount = filter === "open" && rows ? rows.length : null;

  useEffect(() => {
    onOpenCount(openCount);
  }, [onOpenCount, openCount]);
  useEffect(() => () => onOpenCount(null), [onOpenCount]);

  const issue = detail.state.status === "ok" ? detail.state.data : null;
  const title = issue && detail.state.status === "ok" ? applyTitle(issue, detail.state.startedAt, ops) : null;
  // Related help follows the issue's title as loaded, not optimistic renames still in flight.
  const related = useFetch(searchHelp, issue ? issue.title : null, selectEpoch);

  const shownLabels =
    labels.state.status === "ok" && selected !== null
      ? applyLabels(labels.state.data, labels.state.startedAt, labelOps, selected)
      : null;

  const setError = (issueId: number, field: Exclude<keyof DetailErrors, "id">, value: string | undefined) =>
    setErrors(e => (e.id === issueId ? { ...e, [field]: value } : e));

  function selectFilter(f: Filter) {
    if (f === filter) return;
    setFilter(f);
    setFilterEpoch(n => n + 1);
  }

  function select(id: number) {
    if (id === selected) return;
    setSelected(id);
    setSelectEpoch(n => n + 1);
    setErrors({ id });
    setTitleInput("");
    setCommentInput("");
    setLabelInput("");
  }

  function isCountedOpen(id: number): boolean {
    return filter === "open" && rows !== null && rows.some(r => r.id === id);
  }

  function runIssueOp(op: IssueOp, request: () => Promise<unknown>, onDecline: (message: string) => void) {
    setOps(os => [...os, op]);
    request().then(
      () => {
        const at = tick();
        setOps(os => os.map(o => (o.seq === op.seq ? { ...o, doneAt: at } : o)));
      },
      (e: unknown) => {
        setOps(os => os.filter(o => o.seq !== op.seq));
        onDecline(errorMessage(e));
      },
    );
  }

  function doAssign(id: number, fromRow: boolean) {
    const who = user;
    if (fromRow) setRowError(null);
    else setError(id, "assign", undefined);
    runIssueOp({ seq: tick(), kind: "assign", id, user: who }, () => api.assign(id, who), msg => {
      if (fromRow) setRowError(msg);
      else setError(id, "assign", msg);
    });
  }

  function doClose(id: number, fromRow: boolean) {
    const counted = isCountedOpen(id);
    if (fromRow) setRowError(null);
    else setError(id, "close", undefined);
    runIssueOp({ seq: tick(), kind: "close", id }, () => api.closeIssue(id), msg => {
      if (counted) onCloseDeclined();
      if (fromRow) setRowError(msg);
      else setError(id, "close", msg);
    });
  }

  function doRename(id: number) {
    const t = titleInput.trim();
    if (!t) return;
    setError(id, "rename", undefined);
    runIssueOp({ seq: tick(), kind: "rename", id, title: t }, () => api.renameIssue(id, t), msg =>
      setError(id, "rename", msg),
    );
  }

  function doPost(id: number) {
    const text = commentInput.trim();
    if (!text) return;
    const author = user;
    const op: PostOp = { seq: tick(), issueId: id, author, text };
    setError(id, "post", undefined);
    setCommentInput("");
    setPosts(ps => [...ps, op]);
    api.addComment(id, author, text).then(
      () => {
        const at = tick();
        setPosts(ps => ps.map(p => (p.seq === op.seq ? { ...p, doneAt: at } : p)));
      },
      (e: unknown) => {
        setPosts(ps => ps.filter(p => p.seq !== op.seq));
        setError(id, "post", errorMessage(e));
      },
    );
  }

  function runLabelOp(op: LabelOp, request: () => Promise<unknown>) {
    setError(op.issueId, "label", undefined);
    setLabelOps(ls => [...ls, op]);
    request().then(
      () => {
        const at = tick();
        setLabelOps(ls => ls.map(l => (l.seq === op.seq ? { ...l, doneAt: at } : l)));
      },
      (e: unknown) => {
        setLabelOps(ls => ls.filter(l => l.seq !== op.seq));
        setError(op.issueId, "label", errorMessage(e));
      },
    );
  }

  function doAddLabel(id: number) {
    const label = labelInput.trim();
    if (!label) return;
    const current =
      shownLabels ??
      labelOps.filter(l => l.issueId === id && l.kind === "add" && l.doneAt === undefined).map(l => l.label);
    if (current.includes(label)) return;
    setLabelInput("");
    runLabelOp({ seq: tick(), issueId: id, kind: "add", label }, () => api.addLabel(id, label));
  }

  function doRemoveLabel(id: number, label: string) {
    runLabelOp({ seq: tick(), issueId: id, kind: "remove", label }, () => api.removeLabel(id, label));
  }

  const shownErrors = errors.id === selected ? errors : { id: selected };

  let listBody: React.ReactNode;
  if (list.state.status === "ok" && rows) {
    listBody = (
      <ul className="rows">
        {rows.map(r => (
          <li key={r.id} className={r.id === selected ? "row selected" : "row"}>
            <button type="button" className="issue" data-testid="issue" onClick={() => select(r.id)}>
              #{r.id} {r.title} ({r.assignee ?? "unassigned"})
            </button>
            <button type="button" data-testid="row-assign" onClick={() => doAssign(r.id, true)}>
              assign to {user}
            </button>
            {filter === "open" && (
              <button type="button" data-testid="row-close" onClick={() => doClose(r.id, true)}>
                close
              </button>
            )}
          </li>
        ))}
      </ul>
    );
  } else if (list.state.status === "error") {
    listBody = <p className="error">list error: {list.state.error}</p>;
  } else {
    listBody = <p className="muted">loading {filter} issues</p>;
  }

  let detailBody: React.ReactNode;
  if (selected === null) {
    detailBody = <p className="muted">select an issue</p>;
  } else {
    const id = selected;
    let head: React.ReactNode;
    if (detail.state.status === "ok") {
      head = issue ? (
        <>
          <h2>
            #{issue.id} {title}
          </h2>
          <p>{issue.body}</p>
        </>
      ) : (
        <p className="error">detail error: issue #{id} not found</p>
      );
    } else if (detail.state.status === "error") {
      head = <p className="error">detail error: {detail.state.error}</p>;
    } else {
      head = <p className="muted">loading #{id}</p>;
    }

    let commentsBody: React.ReactNode;
    if (comments.state.status === "ok") {
      const startedAt = comments.state.startedAt;
      const all: { key: string; text: string }[] = [
        ...comments.state.data.map((c: Comment, i) => ({ key: `c${i}`, text: `${c.author}: ${c.text}` })),
        ...posts
          .filter(p => p.issueId === id && active(p, startedAt))
          .map(p => ({
            key: `p${p.seq}`,
            text: `${p.author}: ${p.text}${p.doneAt === undefined ? " (sending…)" : ""}`,
          })),
      ];
      commentsBody = (
        <ul>
          {all.map(c => (
            <li key={c.key} data-testid="comment">
              {c.text}
            </li>
          ))}
        </ul>
      );
    } else if (comments.state.status === "error") {
      commentsBody = <p className="error">comments error: {comments.state.error}</p>;
    } else {
      commentsBody = <p className="muted">loading comments</p>;
    }

    let labelsBody: React.ReactNode;
    if (shownLabels) {
      labelsBody = (
        <ul className="labels">
          {shownLabels.map(l => (
            <li key={l}>
              <span data-testid="label">{l}</span>{" "}
              <button type="button" data-testid="remove-label" onClick={() => doRemoveLabel(id, l)}>
                remove {l}
              </button>
            </li>
          ))}
        </ul>
      );
    } else if (labels.state.status === "error") {
      labelsBody = <p className="error">labels error: {labels.state.error}</p>;
    } else {
      labelsBody = <p className="muted">loading labels</p>;
    }

    let relatedBody: React.ReactNode = null;
    if (issue) {
      const query = issue.title;
      let inner: React.ReactNode;
      if (related.state.status === "ok") {
        const hits = related.state.data.slice(0, 3);
        inner =
          hits.length === 0 ? (
            <p className="muted">no related help</p>
          ) : (
            hits.map(h => (
              <button key={h.id} type="button" data-testid="related-hit" onClick={() => onOpenHelp(query, h)}>
                {h.name}
              </button>
            ))
          );
      } else if (related.state.status === "error") {
        inner = <p className="error">related help failed: {related.state.error}</p>;
      } else {
        inner = <p className="muted">finding related help</p>;
      }
      relatedBody = (
        <section data-testid="related">
          <h3>Related help</h3>
          {inner}
        </section>
      );
    }

    detailBody = (
      <>
        {head}
        <button type="button" data-testid="retry" onClick={detail.reload}>
          retry
        </button>
        <div className="actions">
          <button type="button" data-testid="assign" onClick={() => doAssign(id, false)}>
            assign to {user}
          </button>
          {shownErrors.assign !== undefined && <p className="error">assign error: {shownErrors.assign}</p>}
          <button type="button" data-testid="close" onClick={() => doClose(id, false)}>
            close
          </button>
          {shownErrors.close !== undefined && <p className="error">close error: {shownErrors.close}</p>}
        </div>
        <form
          onSubmit={e => {
            e.preventDefault();
            doRename(id);
          }}
        >
          <input
            data-testid="title-input"
            aria-label="New title"
            value={titleInput}
            onChange={e => setTitleInput(e.target.value)}
          />
          <button type="submit" data-testid="rename">
            rename
          </button>
        </form>
        {shownErrors.rename !== undefined && <p className="error">rename error: {shownErrors.rename}</p>}

        <section>
          <h3>Labels</h3>
          <div data-testid="labels">{labelsBody}</div>
          <form
            onSubmit={e => {
              e.preventDefault();
              doAddLabel(id);
            }}
          >
            <input
              data-testid="label-input"
              aria-label="Label"
              value={labelInput}
              onChange={e => setLabelInput(e.target.value)}
            />
            <button type="submit" data-testid="add-label">
              add label
            </button>
          </form>
          {shownErrors.label !== undefined && <p className="error">label error: {shownErrors.label}</p>}
        </section>

        <section>
          <h3>Comments</h3>
          <div data-testid="comments">{commentsBody}</div>
          <form
            onSubmit={e => {
              e.preventDefault();
              doPost(id);
            }}
          >
            <input
              data-testid="comment-input"
              aria-label="Comment"
              value={commentInput}
              onChange={e => setCommentInput(e.target.value)}
            />
            <button type="submit" data-testid="post">
              post
            </button>
          </form>
          {shownErrors.post !== undefined && <p className="error">post error: {shownErrors.post}</p>}
        </section>
        {relatedBody}
      </>
    );
  }

  return (
    <div className="issues">
      <div className="toolbar">
        <label>
          user{" "}
          <input data-testid="user" value={user} onChange={e => setUser(e.target.value)} />
        </label>
        <button
          type="button"
          data-testid="filter-open"
          aria-pressed={filter === "open"}
          onClick={() => selectFilter("open")}
        >
          open
        </button>
        <button
          type="button"
          data-testid="filter-closed"
          aria-pressed={filter === "closed"}
          onClick={() => selectFilter("closed")}
        >
          closed
        </button>
      </div>
      {rowError !== null && (
        <p className="error" data-testid="row-error">
          row error: {rowError}
        </p>
      )}
      <div className="panes">
        <div data-testid="list" className="list">
          {listBody}
        </div>
        <div data-testid="detail" className="detail">
          {detailBody}
        </div>
      </div>
    </div>
  );
}
