import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { fetchItem, search } from "./api";
import type { Hit, Item } from "./api";
import { errorMessage } from "./util";

export type HelpSeed = { query: string; id: number };

type Results = { q: string; hits: Hit[]; error: string | null };

type ItemState =
  | { id: number; status: "loading" }
  | { id: number; status: "ok"; data: Item }
  | { id: number; status: "notfound" }
  | { id: number; status: "error"; error: string };

function loadItem(id: number, setItem: Dispatch<SetStateAction<ItemState | null>>): void {
  fetchItem(id).then(
    (data) =>
      setItem((s) => {
        if (s === null || s.id !== id) return s;
        return data === null ? { id, status: "notfound" } : { id, status: "ok", data };
      }),
    (e: unknown) =>
      setItem((s) => (s === null || s.id !== id ? s : { id, status: "error", error: errorMessage(e) })),
  );
}

export default function HelpPage({ seed }: { seed: HelpSeed | null }) {
  const [seedId] = useState<number | null>(seed === null ? null : seed.id);
  const [query, setQuery] = useState(seed === null ? "" : seed.query);
  const [results, setResults] = useState<Results>({ q: "", hits: [], error: null });
  const [selectedId, setSelectedId] = useState<number | null>(seedId);
  const [item, setItem] = useState<ItemState | null>(
    seedId === null ? null : { id: seedId, status: "loading" },
  );

  useEffect(() => {
    if (seedId !== null) loadItem(seedId, setItem);
  }, [seedId]);

  useEffect(() => {
    if (query.length < 2) return;
    let ignore = false;
    search(query).then(
      (hits) => {
        if (!ignore) setResults({ q: query, hits, error: null });
      },
      (e: unknown) => {
        if (!ignore) setResults({ q: query, hits: [], error: errorMessage(e) });
      },
    );
    return () => {
      ignore = true;
    };
  }, [query]);

  function pick(hit: Hit) {
    setSelectedId(hit.id);
    setItem({ id: hit.id, status: "loading" });
    loadItem(hit.id, setItem);
  }

  function retryItem() {
    if (item === null) return;
    setItem({ id: item.id, status: "loading" });
    loadItem(item.id, setItem);
  }

  const fresh = results.q === query;

  return (
    <div>
      <label>
        Search help <input data-testid="query" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>

      <div data-testid="results" aria-live="polite">
        {query.length === 1 && `too short: ${query}`}
        {query.length >= 2 && (
          <>
            <p>
              {!fresh
                ? "searching…"
                : results.error !== null
                  ? `search failed: ${results.error}`
                  : `${results.hits.length} results for ${query}`}
            </p>
            <ul>
              {results.hits.map((hit) => (
                <li key={hit.id}>
                  <button type="button" data-testid="hit" onClick={() => pick(hit)}>
                    {`${hit.id === selectedId ? "> " : ""}${hit.name}`}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <section data-testid="item" aria-live="polite">
        {item === null && "pick a result"}
        {item !== null && item.status === "loading" && "loading…"}
        {item !== null && item.status === "ok" && (
          <div>
            <h3>{item.data.name}</h3>
            <p>{item.data.blurb}</p>
          </div>
        )}
        {item !== null && item.status === "notfound" && `item ${item.id} not found`}
        {item !== null && item.status === "error" && (
          <div>
            <p>{`failed: ${item.error}`}</p>
            <button type="button" data-testid="retry-item" onClick={retryItem}>
              retry
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
