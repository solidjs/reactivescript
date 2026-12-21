import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { helpMachine } from "./machines/help";

export function HelpPage({ actor }: { actor: ActorRefFrom<typeof helpMachine> }) {
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;
  const { results, selectedId } = context;

  return (
    <section className="help">
      <label className="field">
        search help{" "}
        <input
          data-testid="query"
          value={context.query}
          onChange={e => actor.send({ type: "query.change", value: e.target.value })}
        />
      </label>

      <div className="columns">
        <div data-testid="results" className="results" aria-live="polite">
          {snapshot.matches({ search: "tooShort" }) && <p>too short: {context.query}</p>}
          {snapshot.matches({ search: "failed" }) && <p role="alert">search failed: {context.searchError}</p>}
          {snapshot.matches({ search: "searching" }) && <p>searching…</p>}
          {results !== null && (
            <>
              <p>
                {results.hits.length} results for {results.q}
              </p>
              <ul>
                {results.hits.map(hit => (
                  <li
                    key={hit.id}
                    data-testid="hit"
                    role="button"
                    tabIndex={0}
                    aria-selected={hit.id === selectedId}
                    onClick={() => actor.send({ type: "hit.select", id: hit.id })}
                    onKeyDown={e => {
                      if (e.key === "Enter" || e.key === " ") actor.send({ type: "hit.select", id: hit.id });
                    }}
                  >
                    {hit.id === selectedId ? `> ${hit.name}` : hit.name}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div data-testid="item" className="item">
          {snapshot.matches({ item: "none" }) && <p>pick a result</p>}
          {snapshot.matches({ item: "loading" }) && <p>loading…</p>}
          {snapshot.matches({ item: "notFound" }) && <p role="alert">item {selectedId} not found</p>}
          {snapshot.matches({ item: "failed" }) && (
            <>
              <p role="alert">failed: {context.itemError}</p>
              <button type="button" data-testid="retry-item" onClick={() => actor.send({ type: "item.retry" })}>
                retry
              </button>
            </>
          )}
          {snapshot.matches({ item: "loaded" }) && context.item && (
            <>
              <h2>{context.item.name}</h2>
              <p>{context.item.blurb}</p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
