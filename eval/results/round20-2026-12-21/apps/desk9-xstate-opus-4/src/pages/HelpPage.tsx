import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { helpMachine, MIN_QUERY, searchTerm } from "../machines/help";

export function HelpPage({ actor }: { actor: ActorRefFrom<typeof helpMachine> }) {
  const snap = useSelector(actor, s => s);
  const c = snap.context;
  const send = actor.send;
  const term = searchTerm(c.query);
  const searching = snap.matches({ search: "searching" });

  return (
    <div className="panel">
      <label>
        Search help{" "}
        <input data-testid="query" type="search" value={c.query} onChange={e => send({ type: "query.change", value: e.target.value })} />
      </label>
      <div data-testid="results" aria-busy={searching}>
        {term.length > 0 && term.length < MIN_QUERY && <p className="muted">too short: {term}</p>}
        {term.length >= MIN_QUERY && (
          <>
            {searching && <p className="muted">searching…</p>}
            {snap.matches({ search: "failed" }) ? (
              <p className="error">search failed: {c.searchError}</p>
            ) : (
              c.results && (
                <>
                  <p>
                    {c.results.hits.length} results for {c.results.q}
                  </p>
                  <ul className="rows hits">
                    {c.results.hits.map(hit => (
                      <li key={hit.id}>
                        <button
                          type="button"
                          data-testid="hit"
                          aria-current={hit.id === c.selectedId}
                          onClick={() => send({ type: "hit.select", id: hit.id })}
                        >
                          {hit.id === c.selectedId ? "> " : ""}
                          {hit.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )
            )}
          </>
        )}
      </div>
      <div className="section" data-testid="item">
        {snap.matches({ item: "none" }) && <p className="muted">pick a result</p>}
        {snap.matches({ item: "loading" }) && <p className="muted">loading…</p>}
        {snap.matches({ item: "notFound" }) && <p className="error">item {c.selectedId} not found</p>}
        {snap.matches({ item: "failed" }) && (
          <>
            <p className="error">failed: {c.itemError}</p>
            <button type="button" data-testid="retry-item" onClick={() => send({ type: "item.retry" })}>
              retry
            </button>
          </>
        )}
        {snap.matches({ item: "loaded" }) && c.item && (
          <>
            <h3>{c.item.name}</h3>
            <p>{c.item.blurb}</p>
          </>
        )}
      </div>
    </div>
  );
}
