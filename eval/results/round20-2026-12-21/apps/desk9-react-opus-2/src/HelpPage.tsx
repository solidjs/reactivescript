import { useEffect, useState } from "react";
import { fetchItem, search, type Hit, type Item } from "./api";
import { errorMessage, nextSeq, type Result } from "./util";

export type HelpStart = { query: string; hits: Hit[]; hit: Hit };

type SearchState = { q: string; seeded: boolean; result: Result<Hit[]> };
type Selection = { id: number; req: number };
type ItemState = { req: number; result: Result<Item | null> };

export default function HelpPage({ start }: { start: HelpStart | null }) {
  const [query, setQuery] = useState(start?.query ?? "");
  const [found, setFound] = useState<SearchState | null>(() =>
    start ? { q: start.query, seeded: true, result: { ok: true, data: start.hits } } : null,
  );
  const [selected, setSelected] = useState<Selection | null>(() => (start ? { id: start.hit.id, req: nextSeq() } : null));
  const [item, setItem] = useState<ItemState | null>(null);

  const asks = query.length >= 2;

  useEffect(() => {
    if (!asks) return;
    let live = true;
    search(query).then(
      hits => { if (live) setFound({ q: query, seeded: false, result: { ok: true, data: hits } }); },
      (e: unknown) => { if (live) setFound({ q: query, seeded: false, result: { ok: false, message: errorMessage(e) } }); },
    );
    return () => { live = false; };
  }, [query, asks]);

  const selId = selected?.id ?? null;
  const selReq = selected?.req ?? null;
  useEffect(() => {
    if (selId === null || selReq === null) return;
    let live = true;
    fetchItem(selId).then(
      data => { if (live) setItem({ req: selReq, result: { ok: true, data } }); },
      (e: unknown) => { if (live) setItem({ req: selReq, result: { ok: false, message: errorMessage(e) } }); },
    );
    return () => { live = false; };
  }, [selId, selReq]);

  const select = (hit: Hit) => {
    if (selected?.id === hit.id) return;
    setSelected({ id: hit.id, req: nextSeq() });
  };
  const retryItem = () => {
    if (selected) setSelected({ id: selected.id, req: nextSeq() });
  };

  let results: React.ReactNode = null;
  if (query.length === 1) {
    results = <p>too short: {query}</p>;
  } else if (asks) {
    const searching = !found || found.q !== query || found.seeded;
    results = (
      <>
        {searching && <p className="muted">searching…</p>}
        {found && found.result.ok && (
          <>
            <p>{found.result.data.length} results for {found.q}</p>
            <ul>
              {found.result.data.map(hit => (
                <li
                  key={hit.id}
                  data-testid="hit"
                  className={hit.id === selId ? "hit selected" : "hit"}
                  role="button"
                  tabIndex={0}
                  aria-pressed={hit.id === selId}
                  onClick={() => select(hit)}
                  onKeyDown={e => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      select(hit);
                    }
                  }}
                >
                  {hit.id === selId ? `> ${hit.name}` : hit.name}
                </li>
              ))}
            </ul>
          </>
        )}
        {found && !found.result.ok && !searching && <p className="error">search failed: {found.result.message}</p>}
      </>
    );
  }

  let pane: React.ReactNode;
  if (!selected) pane = <p>pick a result</p>;
  else if (!item || item.req !== selected.req) pane = <p>loading…</p>;
  else if (!item.result.ok)
    pane = (
      <>
        <p className="error">failed: {item.result.message}</p>
        <button data-testid="retry-item" onClick={retryItem}>retry</button>
      </>
    );
  else if (item.result.data === null) pane = <p>item {selected.id} not found</p>;
  else
    pane = (
      <>
        <h3>{item.result.data.name}</h3>
        <p>{item.result.data.blurb}</p>
      </>
    );

  return (
    <section className="page help">
      <label>
        Search help{" "}
        <input data-testid="query" type="search" value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      <div data-testid="results" aria-live="polite">{results}</div>
      <div data-testid="item" className="pane">{pane}</div>
    </section>
  );
}
