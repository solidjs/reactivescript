import { useEffect, useRef, useState } from "react";
import * as api from "./api.js";
import type { Hit, Item } from "./api.js";
import { errorMessage, type HelpInit } from "./shared";

type Results = { kind: "ok"; q: string; hits: Hit[] } | { kind: "error"; message: string } | null;
type ItemState =
  | { status: "loading" }
  | { status: "ok"; item: Item | null }
  | { status: "error"; message: string };

const MIN_QUERY = 2;

export function HelpPage({ init }: { init?: HelpInit }) {
  const [query, setQuery] = useState(init?.query ?? "");
  const [results, setResults] = useState<Results>(init ? { kind: "ok", q: init.query, hits: init.hits } : null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<number | null>(init?.selected ?? null);
  const [item, setItem] = useState<ItemState>({ status: "loading" });

  const searchReq = useRef(0);
  const itemReq = useRef(0);

  // Opened from a related hit: load the preselected item.
  const initialId = init?.selected;
  useEffect(() => {
    if (initialId === undefined) return;
    itemReq.current += 1;
    const req = itemReq.current;
    let alive = true;
    api.fetchItem(initialId).then(
      found => {
        if (alive && itemReq.current === req) setItem({ status: "ok", item: found });
      },
      (e: unknown) => {
        if (alive && itemReq.current === req) setItem({ status: "error", message: errorMessage(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [initialId]);

  const loadItem = (id: number) => {
    itemReq.current += 1;
    const req = itemReq.current;
    setItem({ status: "loading" });
    api.fetchItem(id).then(
      found => {
        if (itemReq.current === req) setItem({ status: "ok", item: found });
      },
      (e: unknown) => {
        if (itemReq.current === req) setItem({ status: "error", message: errorMessage(e) });
      },
    );
  };

  const changeQuery = (q: string) => {
    setQuery(q);
    searchReq.current += 1;
    const req = searchReq.current;
    if (q.length < MIN_QUERY) {
      setResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    api.search(q).then(
      hits => {
        if (searchReq.current !== req) return;
        setResults({ kind: "ok", q, hits });
        setSearching(false);
      },
      (e: unknown) => {
        if (searchReq.current !== req) return;
        setResults({ kind: "error", message: errorMessage(e) });
        setSearching(false);
      },
    );
  };

  const pick = (id: number) => {
    setSelected(id);
    loadItem(id);
  };

  return (
    <div>
      <label>
        Search help{" "}
        <input data-testid="query" type="search" value={query} onChange={e => changeQuery(e.target.value)} />
      </label>
      <div data-testid="results" aria-live="polite">
        {query.length === 0 ? null : query.length < MIN_QUERY ? (
          <p>{`too short: ${query}`}</p>
        ) : (
          <>
            {searching && <p>searching…</p>}
            {results?.kind === "error" && !searching && <p className="error">{`search failed: ${results.message}`}</p>}
            {results?.kind === "ok" && (
              <>
                <p>{`${results.hits.length} results for ${results.q}`}</p>
                <ul>
                  {results.hits.map(hit => (
                    <li
                      key={hit.id}
                      data-testid="hit"
                      role="button"
                      tabIndex={0}
                      aria-selected={hit.id === selected}
                      onClick={() => pick(hit.id)}
                      onKeyDown={e => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          pick(hit.id);
                        }
                      }}
                    >
                      {hit.id === selected ? `> ${hit.name}` : hit.name}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
      <div data-testid="item" aria-live="polite">
        {selected === null ? (
          <p>pick a result</p>
        ) : item.status === "loading" ? (
          <p>loading…</p>
        ) : item.status === "error" ? (
          <>
            <p className="error">{`failed: ${item.message}`}</p>
            <button type="button" data-testid="retry-item" onClick={() => loadItem(selected)}>
              retry
            </button>
          </>
        ) : item.item === null ? (
          <p>{`item ${selected} not found`}</p>
        ) : (
          <>
            <h2>{item.item.name}</h2>
            <p>{item.item.blurb}</p>
          </>
        )}
      </div>
    </div>
  );
}
