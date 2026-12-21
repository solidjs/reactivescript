import { useEffect, useState } from "react";
import * as api from "./api.js";
import type { Hit } from "./api.js";
import { errMsg, useAsync } from "./async";

/** Opens the help page as if `query` had been typed and the hit `selected` clicked. */
export type HelpInit = { query: string; hits: Hit[]; selected: number };

type SearchState = { status: "ok"; hits: Hit[] } | { status: "error"; error: string };
type SearchResult = { q: string; gen: number; state: SearchState };

export function HelpPage({ init }: { init: HelpInit | null }) {
  const [query, setQuery] = useState(init?.query ?? "");
  const [gen, setGen] = useState(0);
  const [result, setResult] = useState<SearchResult | null>(
    init !== null ? { q: init.query, gen: 0, state: { status: "ok", hits: init.hits } } : null,
  );
  const [selected, setSelected] = useState<number | null>(init?.selected ?? null);
  const [itemNonce, setItemNonce] = useState(0);
  const item = useAsync(api.fetchItem, selected, itemNonce);

  useEffect(() => {
    if (query.length < 2) return;
    let live = true;
    api.search(query).then(
      hits => {
        if (live) setResult({ q: query, gen, state: { status: "ok", hits } });
      },
      (e: unknown) => {
        if (live) setResult({ q: query, gen, state: { status: "error", error: errMsg(e) } });
      },
    );
    return () => {
      live = false;
    };
  }, [query, gen]);

  const onType = (q: string) => {
    if (q === query) return;
    setQuery(q);
    setGen(g => g + 1);
    setSelected(null);
    if (q.length < 2) setResult(null);
  };

  const select = (id: number) => {
    if (id === selected) return;
    setSelected(id);
    setItemNonce(n => n + 1);
  };

  const current = result !== null && result.q === query && result.gen === gen ? result : null;
  const shown = current ?? (result !== null && result.state.status === "ok" ? result : null);

  const renderHits = (r: SearchResult) =>
    r.state.status === "ok" ? (
      <>
        <p>{`${r.state.hits.length} results for ${r.q}`}</p>
        <ul>
          {r.state.hits.map(hit => (
            <li key={hit.id}>
              <button
                data-testid="hit"
                className={hit.id === selected ? "selected" : undefined}
                aria-pressed={hit.id === selected}
                onClick={() => select(hit.id)}
              >
                {hit.id === selected ? `> ${hit.name}` : hit.name}
              </button>
            </li>
          ))}
        </ul>
      </>
    ) : (
      <p className="error">search failed: {r.state.error}</p>
    );

  return (
    <div className="help">
      <label>
        Search help{" "}
        <input data-testid="query" type="search" value={query} onChange={e => onType(e.target.value)} />
      </label>
      <div className="columns">
        <div data-testid="results" className="results" aria-live="polite">
          {query.length === 0 ? null : query.length === 1 ? (
            <p>too short: {query}</p>
          ) : (
            <>
              {current === null && <p>searching…</p>}
              {shown !== null && renderHits(shown)}
            </>
          )}
        </div>
        <div data-testid="item" className="item">
          {selected === null || item === null ? (
            <p>pick a result</p>
          ) : item.status === "loading" ? (
            <p>loading…</p>
          ) : item.status === "error" ? (
            <>
              <p className="error">failed: {item.error}</p>
              <button data-testid="retry-item" onClick={() => setItemNonce(n => n + 1)}>
                retry
              </button>
            </>
          ) : item.data === null ? (
            <p>item {selected} not found</p>
          ) : (
            <>
              <h2>{item.data.name}</h2>
              <p>{item.data.blurb}</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
