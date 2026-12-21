import { useEffect, useState } from "react";
import { fetchItem, search, type Hit, type Item } from "../api";
import { errorMessage, fail, ok, type Loaded } from "../util";

/** A help page opened from elsewhere: its query and the hit to select. */
export type HelpSeed = { query: string; id: number };

type SearchResult = { q: string; result: Loaded<Hit[]> };
type ItemResult = { key: string; result: Loaded<Item | null> };

export function HelpPage({ seed }: { seed: HelpSeed | null }) {
  const [query, setQuery] = useState(seed?.query ?? "");
  const [results, setResults] = useState<SearchResult | null>(null);
  const [selected, setSelected] = useState<number | null>(seed?.id ?? null);
  const [itemAttempt, setItemAttempt] = useState(0);
  const [itemRes, setItemRes] = useState<ItemResult | null>(null);

  useEffect(() => {
    if (query.length < 2) return;
    let live = true;
    search(query).then(
      hits => {
        if (live) setResults({ q: query, result: ok(hits) });
      },
      e => {
        if (live) setResults({ q: query, result: fail(errorMessage(e)) });
      },
    );
    return () => {
      live = false;
    };
  }, [query]);

  useEffect(() => {
    if (selected === null) return;
    const key = `${selected}:${itemAttempt}`;
    let live = true;
    fetchItem(selected).then(
      item => {
        if (live) setItemRes({ key, result: ok(item) });
      },
      e => {
        if (live) setItemRes({ key, result: fail(errorMessage(e)) });
      },
    );
    return () => {
      live = false;
    };
  }, [selected, itemAttempt]);

  function onQueryChange(value: string) {
    setQuery(value);
    if (value.length < 2) setResults(null);
  }

  const latest = results?.result ?? null;
  const isFresh = results !== null && results.q === query;
  const hits = latest !== null && latest.ok ? latest.value : [];
  const itemKey = selected === null ? null : `${selected}:${itemAttempt}`;
  const item = itemRes !== null && itemRes.key === itemKey ? itemRes.result : null;

  let status: string | null = null;
  if (query.length === 1) {
    status = `too short: ${query}`;
  } else if (query.length >= 2) {
    if (!isFresh) status = "searching…";
    else if (latest !== null && !latest.ok) status = `search failed: ${latest.error}`;
    else status = `${hits.length} results for ${query}`;
  }

  return (
    <section className="help">
      <label>
        Search help
        <input data-testid="query" value={query} onChange={e => onQueryChange(e.target.value)} />
      </label>

      <div data-testid="results">
        {status !== null && <p>{status}</p>}
        {query.length >= 2 && hits.length > 0 && (
          <ul>
            {hits.map(h => (
              <li key={h.id}>
                <button
                  type="button"
                  data-testid="hit"
                  aria-pressed={h.id === selected}
                  onClick={() => setSelected(h.id)}
                >
                  {`${h.id === selected ? "> " : ""}${h.name}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="item">
        {selected === null && "pick a result"}
        {selected !== null && item === null && "loading…"}
        {selected !== null && item !== null && !item.ok && (
          <>
            <p>{`failed: ${item.error}`}</p>
            <button type="button" data-testid="retry-item" onClick={() => setItemAttempt(a => a + 1)}>
              retry
            </button>
          </>
        )}
        {selected !== null && item !== null && item.ok && item.value === null && `item ${selected} not found`}
        {selected !== null && item !== null && item.ok && item.value !== null && (
          <>
            <h3>{item.value.name}</h3>
            <p>{item.value.blurb}</p>
          </>
        )}
      </div>
    </section>
  );
}
