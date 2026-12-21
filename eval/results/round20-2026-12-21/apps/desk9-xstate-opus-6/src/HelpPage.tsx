import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { helpMachine } from "./helpMachine";

export function HelpPage({ actor }: { actor: ActorRefFrom<typeof helpMachine> }) {
  const state = useSelector(actor, s => s);
  const { context } = state;
  const send = actor.send;
  const searching = state.matches({ search: "searching" });

  return (
    <section className="help">
      <label>
        Search help{" "}
        <input
          data-testid="query"
          type="search"
          value={context.query}
          onChange={e => send({ type: "query.change", value: e.target.value })}
        />
      </label>
      <div className="columns">
        <div data-testid="results" className="results" aria-live="polite" aria-busy={searching}>
          {state.matches({ search: "tooShort" }) && <p className="muted">too short: {context.query}</p>}
          {searching && <p className="muted">searching…</p>}
          {state.matches({ search: "failed" }) && <p className="error">search failed: {context.searchError}</p>}
          {(searching || state.matches({ search: "done" })) && context.hits !== null && (
            <>
              <p>
                {context.hits.length} results for {context.hitsFor}
              </p>
              <ul>
                {context.hits.map(hit => (
                  <li
                    key={hit.id}
                    data-testid="hit"
                    className={hit.id === context.selectedId ? "hit selected" : "hit"}
                    onClick={() => send({ type: "hit.select", id: hit.id })}
                  >
                    <button type="button" aria-pressed={hit.id === context.selectedId}>
                      {hit.id === context.selectedId ? `> ${hit.name}` : hit.name}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div data-testid="item" className="item">
          {state.matches({ item: "none" }) && <p className="muted">pick a result</p>}
          {state.matches({ item: "loading" }) && <p className="muted">loading…</p>}
          {state.matches({ item: "answered" }) &&
            (context.item === null ? (
              <p className="error">item {context.selectedId} not found</p>
            ) : (
              <>
                <h2>{context.item.name}</h2>
                <p>{context.item.blurb}</p>
              </>
            ))}
          {state.matches({ item: "failed" }) && (
            <>
              <p className="error">failed: {context.itemError}</p>
              <button type="button" data-testid="retry-item" onClick={() => send({ type: "item.retry" })}>
                retry
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
