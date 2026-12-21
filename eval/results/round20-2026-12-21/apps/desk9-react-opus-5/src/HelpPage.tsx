import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import type { Hit, Item } from "./api";
import { errorMessage } from "./util";

export type HelpInit = { query: string; hits: Hit[]; selected: number };

type Shown = { q: string; hits: Hit[] };
type ItemResult =
  | { id: number; attempt: number; status: "ok"; item: Item }
  | { id: number; attempt: number; status: "missing" }
  | { id: number; attempt: number; status: "error"; error: string };

export default function HelpPage({ init }: { init: HelpInit | null }) {
  const [query, setQuery] = useState(init?.query ?? "");
  const [shown, setShown] = useState<Shown | null>(init ? { q: init.query, hits: init.hits } : null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchToken = useRef(0);

  const [selected, setSelected] = useState<number | null>(init?.selected ?? null);
  const [attempt, setAttempt] = useState(0);
  const [item, setItem] = useState<ItemResult | null>(null);

  const onQuery = (q: string) => {
    setQuery(q);
    const token = ++searchToken.current;
    if (q.length < 2) {
      setShown(null);
      setSearching(false);
      setSearchError(null);
      return;
    }
    setSearching(true);
    api.search(q).then(
      hits => {
        if (token !== searchToken.current) return;
        setShown({ q, hits });
        setSearchError(null);
        setSearching(false);
      },
      (e: unknown) => {
        if (token !== searchToken.current) return;
        setShown(null);
        setSearchError(errorMessage(e));
        setSearching(false);
      },
    );
  };

  useEffect(() => {
    if (selected === null) return;
    let live = true;
    api.fetchItem(selected).then(
      answer => {
        if (!live) return;
        setItem(answer ? { id: selected, attempt, status: "ok", item: answer } : { id: selected, attempt, status: "missing" });
      },
      (e: unknown) => {
        if (live) setItem({ id: selected, attempt, status: "error", error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [selected, attempt]);
  const currentItem = item && item.id === selected && item.attempt === attempt ? item : null;

  const select = (id: number) => {
    if (id === selected) return;
    setSelected(id);
    setAttempt(n => n + 1);
  };

  return (
    <section className="help">
      <label>
        Search help{" "}
        <input data-testid="query" type="search" value={query} onChange={e => onQuery(e.target.value)} />
      </label>
      <div className="columns">
        <div data-testid="results" className="results">
          {query.length === 1 && <p>too short: {query}</p>}
          {query.length >= 2 && (
            <>
              {searching && <p>searching…</p>}
              {searchError !== null && <p className="error">search failed: {searchError}</p>}
              {shown && (
                <>
                  <p>
                    {shown.hits.length} results for {shown.q}
                  </p>
                  <ul>
                    {shown.hits.map(hit => (
                      <li
                        key={hit.id}
                        data-testid="hit"
                        role="button"
                        tabIndex={0}
                        className={hit.id === selected ? "selected" : undefined}
                        onClick={() => select(hit.id)}
                        onKeyDown={e => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            select(hit.id);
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
        <div data-testid="item" className="item">
          {selected === null && <p>pick a result</p>}
          {selected !== null && !currentItem && <p>loading…</p>}
          {currentItem?.status === "ok" && (
            <>
              <h2>{currentItem.item.name}</h2>
              <p>{currentItem.item.blurb}</p>
            </>
          )}
          {currentItem?.status === "missing" && <p>item {currentItem.id} not found</p>}
          {currentItem?.status === "error" && (
            <>
              <p className="error">failed: {currentItem.error}</p>
              <button data-testid="retry-item" onClick={() => setAttempt(n => n + 1)}>
                retry
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
