import { useCallback, useEffect, useState } from "react";
import { fetchItem, search, type Hit } from "./api.js";
import { message } from "./clock";
import { useAsync } from "./useAsync";

type Answer = { q: string; hits: Hit[] } | { q: string; error: string };

export default function HelpPage({
  initialQuery = "",
  initialHit = null,
}: {
  initialQuery?: string;
  initialHit?: number | null;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [selected, setSelected] = useState<number | null>(initialHit);
  // The answer on screen; it stays while a newer search is in the air.
  const [answer, setAnswer] = useState<Answer | null>(null);

  const q = query.trim();
  const searchable = q.length >= 2;

  useEffect(() => {
    if (!searchable) return;
    let live = true;
    search(q).then(
      hits => {
        if (live) setAnswer({ q, hits });
      },
      (e: unknown) => {
        if (live) setAnswer({ q, error: message(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [q, searchable]);

  const onChange = (value: string) => {
    setQuery(value);
    if (value.trim() !== q) {
      setSelected(null);
      if (value.trim().length < 2) setAnswer(null);
    }
  };

  const searching = searchable && answer?.q !== q;

  return (
    <section className="help">
      <label className="field">
        Search help{" "}
        <input
          data-testid="query"
          type="search"
          value={query}
          onChange={e => onChange(e.target.value)}
        />
      </label>
      <div className="columns">
        <div data-testid="results" className="results" aria-busy={searching} aria-live="polite">
          {q !== "" && !searchable && <p>too short: {q}</p>}
          {searching && <p>searching…</p>}
          {searchable && answer && "error" in answer && !searching && (
            <p className="error">search failed: {answer.error}</p>
          )}
          {searchable && answer && "hits" in answer && (
            <>
              <p>
                {answer.hits.length} results for {answer.q}
              </p>
              <ul>
                {answer.hits.map(h => (
                  <li key={h.id}>
                    <button
                      type="button"
                      className="link"
                      data-testid="hit"
                      aria-current={h.id === selected}
                      onClick={() => setSelected(h.id)}
                    >
                      {h.id === selected ? `> ${h.name}` : h.name}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div data-testid="item" className="item">
          {selected === null ? <p>pick a result</p> : <ItemPane key={selected} id={selected} />}
        </div>
      </div>
    </section>
  );
}

function ItemPane({ id }: { id: number }) {
  const load = useCallback(() => fetchItem(id), [id]);
  const [item, retry] = useAsync(load);
  if (item.status === "loading") return <p aria-busy="true">loading…</p>;
  if (item.status === "error")
    return (
      <div>
        <p className="error">failed: {item.error}</p>
        <button type="button" data-testid="retry-item" onClick={retry}>
          retry
        </button>
      </div>
    );
  if (!item.data) return <p>item {id} not found</p>;
  return (
    <article>
      <h2>{item.data.name}</h2>
      <p>{item.data.blurb}</p>
    </article>
  );
}
