import { useEffect, useState } from "react";
import {
  addComment,
  addLabel,
  fetchComments,
  fetchIssue,
  fetchLabels,
  removeLabel,
  renameIssue,
  search,
  type Hit,
  type Issue,
  type IssueDetail,
} from "./api.js";
import { errorMessage } from "./errors";

type Props = {
  id: number;
  user: string;
  rowTitle: string | undefined;
  onPatchRow: (id: number, patch: Partial<Issue>) => void;
  onAssign: (id: number) => Promise<string | null>;
  onClose: (id: number) => Promise<string | null>;
  onOpenHelp: (query: string, id: number) => void;
};

type Load =
  | { status: "loading" }
  | { status: "ok"; issue: IssueDetail }
  | { status: "missing" }
  | { status: "error"; message: string };

// One selected issue. It is keyed by its id, so selecting another issue starts it afresh
// and any error from the previous one goes with it.
export function IssueView({ id, user, rowTitle, onPatchRow, onAssign, onClose, onOpenHelp }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [renamed, setRenamed] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [renameErr, setRenameErr] = useState<string | null>(null);
  const [assignErr, setAssignErr] = useState<string | null>(null);
  const [closeErr, setCloseErr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchIssue(id).then(
      issue => {
        if (active) setLoad(issue === null ? { status: "missing" } : { status: "ok", issue });
      },
      e => {
        if (active) setLoad({ status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [id, attempt]);

  const loadedTitle = load.status === "ok" ? load.issue.title : (rowTitle ?? "");
  const title = renamed ?? loadedTitle;

  const retry = () => {
    setLoad({ status: "loading" });
    setAttempt(a => a + 1);
  };

  const rename = async () => {
    const next = newTitle.trim();
    if (next === "") return;
    const prev = title;
    setRenameErr(null);
    setRenamed(next);
    onPatchRow(id, { title: next });
    try {
      await renameIssue(id, next);
    } catch (e) {
      setRenamed(prev);
      onPatchRow(id, { title: prev });
      setRenameErr(errorMessage(e));
    }
  };

  const assignMe = async () => {
    setAssignErr(null);
    const err = await onAssign(id);
    if (err !== null) setAssignErr(err);
  };

  const closeMe = async () => {
    setCloseErr(null);
    const err = await onClose(id);
    if (err !== null) setCloseErr(err);
  };

  return (
    <section data-testid="detail" aria-label="Issue">
      {load.status === "loading" && <p>{`loading #${id}`}</p>}
      {load.status === "missing" && <p role="alert">{`detail error: issue #${id} not found`}</p>}
      {load.status === "error" && <p role="alert">{`detail error: ${load.message}`}</p>}
      {load.status === "ok" && (
        <article>
          <h2>{`#${id} ${title}`}</h2>
          <p>{load.issue.body}</p>
        </article>
      )}
      <button data-testid="retry" onClick={retry}>
        retry
      </button>

      <div>
        <button data-testid="assign" onClick={() => void assignMe()}>
          {`assign to ${user}`}
        </button>
        {assignErr !== null && <p role="alert">{assignErr}</p>}
      </div>

      <div>
        <input
          data-testid="title-input"
          aria-label="New title"
          value={newTitle}
          onChange={e => setNewTitle(e.target.value)}
        />
        <button data-testid="rename" onClick={() => void rename()}>
          rename
        </button>
        {renameErr !== null && <p role="alert">{`rename error: ${renameErr}`}</p>}
      </div>

      <div>
        <button data-testid="close" onClick={() => void closeMe()}>
          close
        </button>
        {closeErr !== null && <p role="alert">{`close error: ${closeErr}`}</p>}
      </div>

      <Comments id={id} user={user} />
      <Labels id={id} />

      {load.status === "ok" && (
        <Related key={title} title={title} onOpen={hit => onOpenHelp(title, hit.id)} />
      )}
    </section>
  );
}

type Entry = { key: number; author: string; text: string; sending: boolean };

let keySeq = 0;
const nextKey = () => ++keySeq;

function Comments({ id, user }: { id: number; user: string }) {
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [items, setItems] = useState<Entry[]>([]);
  const [draft, setDraft] = useState("");
  const [postErr, setPostErr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchComments(id).then(
      list => {
        if (!active) return;
        const entries = list.map(c => ({ key: nextKey(), author: c.author, text: c.text, sending: false }));
        setItems(prev => [...entries, ...prev]);
        setLoading(false);
      },
      e => {
        if (!active) return;
        setLoadErr(errorMessage(e));
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [id]);

  const post = async () => {
    const text = draft.trim();
    if (text === "") return;
    const key = nextKey();
    setPostErr(null);
    setDraft("");
    setItems(prev => [...prev, { key, author: user, text, sending: true }]);
    try {
      const c = await addComment(id, user, text);
      setItems(prev => prev.map(e => (e.key === key ? { key, author: c.author, text: c.text, sending: false } : e)));
    } catch (e) {
      setItems(prev => prev.filter(x => x.key !== key));
      setPostErr(errorMessage(e));
    }
  };

  return (
    <section aria-label="Comments">
      <div data-testid="comments">
        {loading && <p>loading comments</p>}
        {loadErr !== null && <p role="alert">{`comments error: ${loadErr}`}</p>}
        <ul>
          {items.map(e => (
            <li key={e.key} data-testid="comment">
              {`${e.author}: ${e.text}${e.sending ? " (sending…)" : ""}`}
            </li>
          ))}
        </ul>
      </div>
      <input
        data-testid="comment-input"
        aria-label="Comment"
        value={draft}
        onChange={e => setDraft(e.target.value)}
      />
      <button data-testid="post" onClick={() => void post()}>
        post
      </button>
      {postErr !== null && <p role="alert">{`post error: ${postErr}`}</p>}
    </section>
  );
}

function Labels({ id }: { id: number }) {
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [labels, setLabels] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchLabels(id).then(
      ls => {
        if (!active) return;
        setLabels(ls);
        setLoading(false);
      },
      e => {
        if (!active) return;
        setLoadErr(errorMessage(e));
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [id]);

  // Adding and removing wait for the labels to load, so the list they change is the real one.
  const ready = !loading && loadErr === null;

  const add = async () => {
    const label = input.trim();
    if (label === "" || labels.includes(label)) return;
    setErr(null);
    setInput("");
    setLabels(ls => [...ls, label]);
    try {
      setLabels(await addLabel(id, label));
    } catch (e) {
      setLabels(ls => ls.filter(l => l !== label));
      setErr(errorMessage(e));
    }
  };

  const remove = async (label: string) => {
    const idx = labels.indexOf(label);
    setErr(null);
    setLabels(ls => ls.filter(l => l !== label));
    try {
      setLabels(await removeLabel(id, label));
    } catch (e) {
      setLabels(ls => {
        const next = [...ls];
        next.splice(Math.min(idx, next.length), 0, label);
        return next;
      });
      setErr(errorMessage(e));
    }
  };

  return (
    <section aria-label="Labels">
      <div data-testid="labels">
        {loading && <p>loading labels</p>}
        {loadErr !== null && <p role="alert">{`labels error: ${loadErr}`}</p>}
        {ready && (
          <ul>
            {labels.map(l => (
              <li key={l}>
                <span data-testid="label">{l}</span>{" "}
                <button data-testid="remove-label" onClick={() => void remove(l)}>
                  {`remove ${l}`}
                </button>
              </li>
            ))}
          </ul>
        )}
        {err !== null && <p role="alert">{`label error: ${err}`}</p>}
      </div>
      <input data-testid="label-input" aria-label="Label" value={input} onChange={e => setInput(e.target.value)} />
      <button data-testid="add-label" disabled={!ready} onClick={() => void add()}>
        add
      </button>
    </section>
  );
}

type RelatedState = { status: "loading" } | { status: "ok"; hits: Hit[] } | { status: "error"; message: string };

function Related({ title, onOpen }: { title: string; onOpen: (hit: Hit) => void }) {
  const [state, setState] = useState<RelatedState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    search(title).then(
      hits => {
        if (active) setState({ status: "ok", hits });
      },
      e => {
        if (active) setState({ status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [title]);

  return (
    <section data-testid="related" aria-label="Related help">
      {state.status === "loading" && <p>finding related help</p>}
      {state.status === "error" && <p role="alert">{`related help failed: ${state.message}`}</p>}
      {state.status === "ok" && state.hits.length === 0 && <p>no related help</p>}
      {state.status === "ok" &&
        state.hits.slice(0, 3).map(h => (
          <button key={h.id} data-testid="related-hit" onClick={() => onOpen(h)}>
            {h.name}
          </button>
        ))}
    </section>
  );
}
