import { useEffect, useState } from "react";
import { fetchItem, search, type Hit, type Item } from "./api.js";
import { errorMessage } from "./errors";

export type HelpSeed = { query: string; id: number | null };

type Done = { q: string; ok: true; hits: Hit[] } | { q: string; ok: false; message: string };

type ItemState =
  | { key: string; status: "ok"; item: Item }
  | { key: string; status: "missing" }
  | { key: string; status: "error"; message: string };

export function HelpPage({ seed }: { seed: HelpSeed }) {
  const [query, setQuery] = useState(seed.query);
  const [done, setDone] = useState<Done | null>(null);
  const [selected, setSelected] = useState<number | null>(seed.id);
  const [itemAttempt, setItemAttempt] = useState(0);
  const [item, setItem] = useState<ItemState | null>(null);

  useEffect(() => {
    if (query.length < 2) return;
    let active = true;
    search(query).then(
      hits => {
        if (active) setDone({ q: query, ok: true, hits });
      },
      e => {
        if (active) setDone({ q: query, ok: false, message: errorMessage(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [query]);

  useEffect(() => {
    if (selected === null) return;
    const key = `${selected}:${itemAttempt}`;
    let active = true;
    fetchItem(selected).then(
      it => {
        if (active) setItem(it === null ? { key, status: "missing" } : { key, status: "ok", item: it });
      },
      e => {
        if (active) setItem({ key, status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [selected, itemAttempt]);

  const itemKey = selected === null ? null : `${selected}:${itemAttempt}`;
  const shown = item !== null && item.key === itemKey ? item : null;
  // Results on screen stay until the answer for the current query replaces them.
  const pending = query.length >= 2 && done?.q !== query;

  return (
    <div className="help">
      <label>
        Search help <input data-testid="query" value={query} onChange={e => setQuery(e.target.value)} />
      </label>

      <div data-testid="results">
        {query.length === 1 && <p>{`too short: ${query}`}</p>}
        {query.length >= 2 && (
          <>
            {pending && <p>searching…</p>}
            {done !== null &&
              (done.ok ? (
                <>
                  <p>{`${done.hits.length} results for ${done.q}`}</p>
                  <ul>
                    {done.hits.map(h => (
                      <li key={h.id}>
                        <button data-testid="hit" onClick={() => setSelected(h.id)}>
                          {`${h.id === selected ? "> " : ""}${h.name}`}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p role="alert">{`search failed: ${done.message}`}</p>
              ))}
          </>
        )}
      </div>

      <section data-testid="item" aria-label="Help item">
        {selected === null ? (
          <p>pick a result</p>
        ) : shown === null ? (
          <p>loading…</p>
        ) : shown.status === "ok" ? (
          <>
            <h2>{shown.item.name}</h2>
            <p>{shown.item.blurb}</p>
          </>
        ) : shown.status === "missing" ? (
          <p>{`item ${selected} not found`}</p>
        ) : (
          <>
            <p role="alert">{`failed: ${shown.message}`}</p>
            <button data-testid="retry-item" onClick={() => setItemAttempt(a => a + 1)}>
              retry
            </button>
          </>
        )}
      </section>
    </div>
  );
}
