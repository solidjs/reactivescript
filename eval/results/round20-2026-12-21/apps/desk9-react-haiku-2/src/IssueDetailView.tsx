import { useEffect, useState, type ReactNode } from "react";
import {
  addComment,
  addLabel,
  fetchComments,
  fetchIssue,
  fetchLabels,
  removeLabel,
  search,
  type Hit,
  type IssueDetail,
} from "./api.js";
import type { HelpSeed } from "./HelpPage";
import { messageOf, newKey, updateOk, type Load } from "./util";

type Props = {
  id: number;
  user: string;
  titleOverride: string | undefined;
  onAssign: (id: number, name: string) => Promise<string | null>;
  onRename: (id: number, title: string) => Promise<string | null>;
  onClose: (id: number) => Promise<string | null>;
  onOpenHelp: (seed: HelpSeed) => void;
};

/** The detail of one selected issue. Keyed by the issue id, so selecting another issue starts it fresh. */
export function IssueDetailView({ id, user, titleOverride, onAssign, onRename, onClose, onOpenHelp }: Props) {
  const [detail, setDetail] = useState<Load<IssueDetail | null>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [titleInput, setTitleInput] = useState("");
  const [assignError, setAssignError] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchIssue(id).then(
      value => {
        if (live) setDetail({ status: "ok", value });
      },
      e => {
        if (live) setDetail({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  function retry() {
    setDetail({ status: "loading" });
    setAttempt(a => a + 1);
  }

  async function assignSelf() {
    setAssignError(null);
    const err = await onAssign(id, user);
    if (err !== null) setAssignError(`assign error: ${err}`);
  }

  async function rename() {
    const title = titleInput.trim();
    if (title === "") return;
    setRenameError(null);
    const err = await onRename(id, title);
    if (err !== null) setRenameError(`rename error: ${err}`);
  }

  async function close() {
    setCloseError(null);
    const err = await onClose(id);
    if (err !== null) setCloseError(`close error: ${err}`);
  }

  let body: ReactNode;
  if (detail.status === "loading") {
    body = <p>{`loading #${id}`}</p>;
  } else if (detail.status === "error") {
    body = <p>{`detail error: ${detail.message}`}</p>;
  } else if (detail.value === null) {
    body = <p>{`detail error: issue #${id} not found`}</p>;
  } else {
    body = (
      <>
        <h2>{`#${id} ${titleOverride ?? detail.value.title}`}</h2>
        <p>{detail.value.body}</p>
      </>
    );
  }

  const loaded = detail.status === "ok" ? detail.value : null;

  return (
    <section data-testid="detail">
      {body}
      <button type="button" data-testid="retry" onClick={retry}>
        retry
      </button>

      <div>
        <button type="button" data-testid="assign" onClick={() => void assignSelf()}>
          {`assign to ${user}`}
        </button>
        {assignError !== null && <p>{assignError}</p>}
      </div>

      <div>
        <input
          data-testid="title-input"
          value={titleInput}
          onChange={e => setTitleInput(e.target.value)}
        />
        <button type="button" data-testid="rename" onClick={() => void rename()}>
          rename
        </button>
        {renameError !== null && <p>{renameError}</p>}
      </div>

      <div>
        <button type="button" data-testid="close" onClick={() => void close()}>
          close
        </button>
        {closeError !== null && <p>{closeError}</p>}
      </div>

      {loaded !== null && <Related title={loaded.title} onOpenHelp={onOpenHelp} />}
      <Comments id={id} user={user} />
      <Labels id={id} />
    </section>
  );
}

function Related({ title, onOpenHelp }: { title: string; onOpenHelp: (seed: HelpSeed) => void }) {
  const [state, setState] = useState<Load<Hit[]>>({ status: "loading" });

  useEffect(() => {
    let live = true;
    search(title).then(
      hits => {
        if (live) setState({ status: "ok", value: hits });
      },
      e => {
        if (live) setState({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [title]);

  return (
    <div data-testid="related">
      {state.status === "loading" && "finding related help"}
      {state.status === "error" && `related help failed: ${state.message}`}
      {state.status === "ok" &&
        (state.value.length === 0
          ? "no related help"
          : state.value.slice(0, 3).map(hit => (
              <button
                key={hit.id}
                type="button"
                data-testid="related-hit"
                onClick={() => onOpenHelp({ query: title, id: hit.id })}
              >
                {hit.name}
              </button>
            )))}
    </div>
  );
}

type CommentRow = { key: number; author: string; text: string; sending: boolean };

function Comments({ id, user }: { id: number; user: string }) {
  const [state, setState] = useState<Load<CommentRow[]>>({ status: "loading" });
  const [text, setText] = useState("");
  const [postError, setPostError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchComments(id).then(
      list => {
        if (live) {
          setState({
            status: "ok",
            value: list.map(c => ({ key: newKey(), author: c.author, text: c.text, sending: false })),
          });
        }
      },
      e => {
        if (live) setState({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [id]);

  async function post() {
    const body = text.trim();
    if (body === "") return;
    const key = newKey();
    setPostError(null);
    setText("");
    setState(s => updateOk(s, rows => [...rows, { key, author: user, text: body, sending: true }]));
    try {
      await addComment(id, user, body);
      setState(s => updateOk(s, rows => rows.map(r => (r.key === key ? { ...r, sending: false } : r))));
    } catch (e) {
      setState(s => updateOk(s, rows => rows.filter(r => r.key !== key)));
      setPostError(`post error: ${messageOf(e)}`);
    }
  }

  return (
    <div>
      <div data-testid="comments">
        {state.status === "loading" && "loading comments"}
        {state.status === "error" && `comments error: ${state.message}`}
        {state.status === "ok" &&
          state.value.map(r => (
            <p key={r.key} data-testid="comment">
              {`${r.author}: ${r.text}${r.sending ? " (sending…)" : ""}`}
            </p>
          ))}
      </div>
      <input data-testid="comment-input" value={text} onChange={e => setText(e.target.value)} />
      <button type="button" data-testid="post" onClick={() => void post()}>
        post
      </button>
      {postError !== null && <p>{postError}</p>}
    </div>
  );
}

function withoutLast(v: string[], label: string): string[] {
  const i = v.lastIndexOf(label);
  return i < 0 ? v : [...v.slice(0, i), ...v.slice(i + 1)];
}

function insertAt(v: string[], index: number, label: string): string[] {
  if (v.includes(label)) return v;
  return [...v.slice(0, index), label, ...v.slice(index)];
}

function Labels({ id }: { id: number }) {
  const [state, setState] = useState<Load<string[]>>({ status: "loading" });
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchLabels(id).then(
      labels => {
        if (live) setState({ status: "ok", value: labels });
      },
      e => {
        if (live) setState({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [id]);

  async function add() {
    const label = input.trim();
    if (label === "" || state.status !== "ok" || state.value.includes(label)) return;
    setError(null);
    setInput("");
    setState(s => updateOk(s, v => [...v, label]));
    try {
      await addLabel(id, label);
    } catch (e) {
      setState(s => updateOk(s, v => withoutLast(v, label)));
      setError(`label error: ${messageOf(e)}`);
    }
  }

  async function remove(label: string) {
    if (state.status !== "ok") return;
    const index = state.value.indexOf(label);
    if (index < 0) return;
    setError(null);
    setState(s => updateOk(s, v => v.filter(x => x !== label)));
    try {
      await removeLabel(id, label);
    } catch (e) {
      setState(s => updateOk(s, v => insertAt(v, index, label)));
      setError(`label error: ${messageOf(e)}`);
    }
  }

  return (
    <div>
      <div data-testid="labels">
        {state.status === "loading" && "loading labels"}
        {state.status === "error" && `labels error: ${state.message}`}
        {state.status === "ok" &&
          state.value.map(label => (
            <span key={label}>
              <span data-testid="label">{label}</span>
              <button type="button" data-testid="remove-label" onClick={() => void remove(label)}>
                {`remove ${label}`}
              </button>
            </span>
          ))}
        {error !== null && <p>{error}</p>}
      </div>
      <input data-testid="label-input" value={input} onChange={e => setInput(e.target.value)} />
      <button type="button" data-testid="add-label" onClick={() => void add()}>
        add label
      </button>
    </div>
  );
}
