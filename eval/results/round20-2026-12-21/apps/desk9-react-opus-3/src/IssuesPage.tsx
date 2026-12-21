import { useCallback, useEffect, useState } from "react";
import {
  addComment,
  addLabel,
  assign,
  closeIssue,
  fetchComments,
  fetchIssue,
  fetchIssues,
  fetchLabels,
  removeLabel,
  renameIssue,
  search,
  type Comment,
  type Issue,
} from "./api.js";
import { message, tick } from "./clock";
import { useAsync } from "./useAsync";

type Filter = "open" | "closed";

/** An issue change sent to the server: pending until `doneAt` is set; dropped if declined. */
type Op = {
  id: number;
  issueId: number;
  kind: "assign" | "rename" | "close";
  value: string;
  doneAt: number | null;
};

/** Whether an op still shows over an answer asked for at `since`. */
const showsOver = (op: Op, since: number) => op.doneAt === null || op.doneAt > since;

function applyOps(issues: Issue[], ops: Op[], since: number, filter: Filter): Issue[] {
  let out = issues;
  for (const op of ops) {
    if (!showsOver(op, since)) continue;
    if (op.kind === "close") {
      if (filter === "open") out = out.filter(i => i.id !== op.issueId);
    } else {
      out = out.map(i =>
        i.id !== op.issueId
          ? i
          : op.kind === "assign"
            ? { ...i, assignee: op.value }
            : { ...i, title: op.value },
      );
    }
  }
  return out;
}

function titleFrom(base: string, ops: Op[], since: number, confirmedOnly: boolean): string {
  let title = base;
  for (const op of ops) {
    if (op.kind !== "rename") continue;
    if (confirmedOnly ? op.doneAt !== null && op.doneAt > since : showsOver(op, since)) title = op.value;
  }
  return title;
}

type RunOp = (kind: Op["kind"], issueId: number, value: string) => Promise<void>;

export type OpenHelp = (query: string, hitId: number) => void;

export default function IssuesPage({
  onOpenCount,
  onOpenHelp,
}: {
  onOpenCount: (n: number) => void;
  onOpenHelp: OpenHelp;
}) {
  const [user, setUser] = useState("guest");
  const [filter, setFilter] = useState<Filter>("open");
  const [selected, setSelected] = useState<number | null>(null);
  const [ops, setOps] = useState<Op[]>([]);
  const [rowError, setRowError] = useState<string | null>(null);

  const load = useCallback(() => fetchIssues(filter), [filter]);
  const [list] = useAsync(load);

  const rows = list.status === "ok" ? applyOps(list.data, ops, list.since, filter) : null;
  const openCount = filter === "open" && rows ? rows.length : null;

  useEffect(() => {
    if (openCount !== null) onOpenCount(openCount);
  }, [openCount, onOpenCount]);

  const runOp: RunOp = (kind, issueId, value) => {
    const id = tick();
    setOps(o => [...o, { id, issueId, kind, value, doneAt: null }]);
    const call: Promise<string> =
      kind === "assign"
        ? assign(issueId, value).then(r => r?.assignee ?? value)
        : kind === "rename"
          ? renameIssue(issueId, value).then(r => r?.title ?? value)
          : closeIssue(issueId).then(() => value);
    return call.then(
      confirmed => {
        const doneAt = tick();
        setOps(o => o.map(x => (x.id === id ? { ...x, value: confirmed, doneAt } : x)));
      },
      (e: unknown) => {
        setOps(o => o.filter(x => x.id !== id));
        throw e;
      },
    );
  };

  const rowAction = (kind: "assign" | "close", issueId: number) => {
    if (kind === "assign" && user.trim() === "") return;
    setRowError(null);
    runOp(kind, issueId, kind === "assign" ? user : "").catch((e: unknown) =>
      setRowError(message(e)),
    );
  };

  const changeFilter = (f: Filter) => {
    if (f !== filter) setFilter(f);
  };

  return (
    <section className="issues">
      <label className="field">
        Current user{" "}
        <input data-testid="user" value={user} onChange={e => setUser(e.target.value)} />
      </label>
      <div className="filters" role="group" aria-label="Filter">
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
      {rowError !== null && (
        <p data-testid="row-error" role="alert" className="error">
          row error: {rowError}
        </p>
      )}
      <div className="columns">
        <div data-testid="list" className="list" aria-busy={list.status === "loading"}>
          {list.status === "loading" && <p>loading {filter} issues</p>}
          {list.status === "error" && <p className="error">list error: {list.error}</p>}
          {rows && (
            <ul>
              {rows.map(issue => (
                <li key={issue.id} className={issue.id === selected ? "row selected" : "row"}>
                  <button
                    type="button"
                    className="link"
                    data-testid="issue"
                    aria-current={issue.id === selected}
                    onClick={() => setSelected(issue.id)}
                  >
                    #{issue.id} {issue.title} ({issue.assignee ?? "unassigned"})
                  </button>{" "}
                  <button
                    type="button"
                    data-testid="row-assign"
                    onClick={() => rowAction("assign", issue.id)}
                  >
                    assign to {user}
                  </button>
                  {filter === "open" && (
                    <>
                      {" "}
                      <button
                        type="button"
                        data-testid="row-close"
                        onClick={() => rowAction("close", issue.id)}
                      >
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
            <Detail
              key={selected}
              id={selected}
              user={user}
              ops={ops.filter(o => o.issueId === selected)}
              runOp={runOp}
              onOpenHelp={onOpenHelp}
            />
          )}
        </div>
      </div>
    </section>
  );
}

function Detail({
  id,
  user,
  ops,
  runOp,
  onOpenHelp,
}: {
  id: number;
  user: string;
  ops: Op[];
  runOp: RunOp;
  onOpenHelp: OpenHelp;
}) {
  const load = useCallback(() => fetchIssue(id), [id]);
  const [issue, retry] = useAsync(load);
  const [titleInput, setTitleInput] = useState("");
  const [assignError, setAssignError] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);

  const doAssign = () => {
    if (user.trim() === "") return;
    setAssignError(null);
    runOp("assign", id, user).catch((e: unknown) => setAssignError(message(e)));
  };
  const doRename = () => {
    const title = titleInput.trim();
    if (title === "") return;
    setRenameError(null);
    runOp("rename", id, title).catch((e: unknown) => setRenameError(message(e)));
  };
  const doClose = () => {
    setCloseError(null);
    runOp("close", id, "").catch((e: unknown) => setCloseError(message(e)));
  };

  const loaded = issue.status === "ok" && issue.data ? issue.data : null;
  const since = issue.status === "ok" ? issue.since : 0;

  return (
    <div>
      <div className="issue-head" aria-busy={issue.status === "loading"}>
        {issue.status === "loading" && <p>loading #{id}</p>}
        {issue.status === "error" && <p className="error">detail error: {issue.error}</p>}
        {issue.status === "ok" && !issue.data && (
          <p className="error">detail error: issue #{id} not found</p>
        )}
        {loaded && (
          <>
            <h2>
              #{loaded.id} {titleFrom(loaded.title, ops, since, false)}
            </h2>
            <p className="body">{loaded.body}</p>
          </>
        )}
        <button type="button" data-testid="retry" onClick={retry}>
          retry
        </button>
      </div>

      <div className="actions">
        <button type="button" data-testid="assign" onClick={doAssign}>
          assign to {user}
        </button>
        {assignError !== null && (
          <p data-testid="assign-error" role="alert" className="error">
            {assignError}
          </p>
        )}
        <form
          className="inline"
          onSubmit={e => {
            e.preventDefault();
            doRename();
          }}
        >
          <input
            data-testid="title-input"
            aria-label="New title"
            value={titleInput}
            onChange={e => setTitleInput(e.target.value)}
          />{" "}
          <button type="submit" data-testid="rename">
            rename
          </button>
        </form>
        {renameError !== null && (
          <p role="alert" className="error">
            rename error: {renameError}
          </p>
        )}
        <button type="button" data-testid="close" onClick={doClose}>
          close
        </button>
        {closeError !== null && (
          <p role="alert" className="error">
            close error: {closeError}
          </p>
        )}
      </div>

      {loaded && (
        <Related
          key={titleFrom(loaded.title, ops, since, true)}
          title={titleFrom(loaded.title, ops, since, true)}
          onOpenHelp={onOpenHelp}
        />
      )}
      <Comments id={id} user={user} />
      <Labels id={id} />
    </div>
  );
}

type Post = { key: number; author: string; text: string; sending: boolean };

function Comments({ id, user }: { id: number; user: string }) {
  const load = useCallback(() => fetchComments(id), [id]);
  const [comments] = useAsync(load);
  const [posts, setPosts] = useState<Post[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const doPost = () => {
    if (text.trim() === "") return;
    const key = tick();
    const author = user;
    const body = text;
    setError(null);
    setText("");
    setPosts(p => [...p, { key, author, text: body, sending: true }]);
    addComment(id, author, body).then(
      (c: Comment) =>
        setPosts(p =>
          p.map(x =>
            x.key === key
              ? { ...x, author: c?.author ?? author, text: c?.text ?? body, sending: false }
              : x,
          ),
        ),
      (e: unknown) => {
        setPosts(p => p.filter(x => x.key !== key));
        setError(message(e));
      },
    );
  };

  return (
    <div className="comments-block">
      <h3>Comments</h3>
      <div data-testid="comments" aria-busy={comments.status === "loading"}>
        {comments.status === "loading" && <p>loading comments</p>}
        {comments.status === "error" && <p className="error">comments error: {comments.error}</p>}
        {comments.status === "ok" && (
          <ul>
            {comments.data.map((c, i) => (
              <li key={`c${i}`} data-testid="comment">
                {c.author}: {c.text}
              </li>
            ))}
            {posts.map(p => (
              <li key={`p${p.key}`} data-testid="comment">
                {p.author}: {p.text}
                {p.sending ? " (sending…)" : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
      <form
        className="inline"
        onSubmit={e => {
          e.preventDefault();
          doPost();
        }}
      >
        <input
          data-testid="comment-input"
          aria-label="Comment"
          value={text}
          onChange={e => setText(e.target.value)}
        />{" "}
        <button type="submit" data-testid="post">
          post
        </button>
      </form>
      {error !== null && (
        <p role="alert" className="error">
          post error: {error}
        </p>
      )}
    </div>
  );
}

type LabelOp = { key: number; kind: "add" | "remove"; label: string };

function Labels({ id }: { id: number }) {
  const load = useCallback(() => fetchLabels(id), [id]);
  const [fetched] = useAsync(load);
  // The latest answer the server gave for a label change, tagged with when that change started.
  const [answer, setAnswer] = useState<{ startedAt: number; labels: string[] } | null>(null);
  const [pending, setPending] = useState<LabelOp[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  let labels: string[] | null = null;
  if (fetched.status === "ok") {
    labels = answer && answer.startedAt > fetched.since ? answer.labels : fetched.data;
    for (const op of pending) {
      if (op.kind === "add") {
        if (!labels.includes(op.label)) labels = [...labels, op.label];
      } else {
        labels = labels.filter(l => l !== op.label);
      }
    }
  }

  const change = (kind: LabelOp["kind"], label: string) => {
    const key = tick();
    setError(null);
    setPending(p => [...p, { key, kind, label }]);
    const call = kind === "add" ? addLabel(id, label) : removeLabel(id, label);
    call.then(
      result => {
        setAnswer(a => (a && a.startedAt > key ? a : { startedAt: key, labels: result }));
        setPending(p => p.filter(x => x.key !== key));
      },
      (e: unknown) => {
        setPending(p => p.filter(x => x.key !== key));
        setError(message(e));
      },
    );
  };

  const doAdd = () => {
    const label = input.trim();
    if (label === "" || labels === null) return;
    if (labels.includes(label)) return;
    setInput("");
    change("add", label);
  };

  return (
    <div className="labels-block">
      <h3>Labels</h3>
      <div data-testid="labels" aria-busy={fetched.status === "loading"}>
        {fetched.status === "loading" && <p>loading labels</p>}
        {fetched.status === "error" && <p className="error">labels error: {fetched.error}</p>}
        {labels && (
          <ul className="chips">
            {labels.map(l => (
              <li key={l}>
                <span data-testid="label">{l}</span>{" "}
                <button type="button" data-testid="remove-label" onClick={() => change("remove", l)}>
                  remove {l}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <form
        className="inline"
        onSubmit={e => {
          e.preventDefault();
          doAdd();
        }}
      >
        <input
          data-testid="label-input"
          aria-label="Label"
          value={input}
          onChange={e => setInput(e.target.value)}
        />{" "}
        <button type="submit" data-testid="add-label">
          add label
        </button>
      </form>
      {error !== null && (
        <p role="alert" className="error">
          label error: {error}
        </p>
      )}
    </div>
  );
}

function Related({ title, onOpenHelp }: { title: string; onOpenHelp: OpenHelp }) {
  const load = useCallback(() => search(title), [title]);
  const [hits] = useAsync(load);
  return (
    <div className="related-block">
      <h3>Related help</h3>
      <div data-testid="related" aria-busy={hits.status === "loading"}>
        {hits.status === "loading" && <p>finding related help</p>}
        {hits.status === "error" && <p className="error">related help failed: {hits.error}</p>}
        {hits.status === "ok" &&
          (hits.data.length === 0 ? (
            <p>no related help</p>
          ) : (
            <ul>
              {hits.data.slice(0, 3).map(h => (
                <li key={h.id}>
                  <button
                    type="button"
                    data-testid="related-hit"
                    onClick={() => onOpenHelp(title, h.id)}
                  >
                    {h.name}
                  </button>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </div>
  );
}
