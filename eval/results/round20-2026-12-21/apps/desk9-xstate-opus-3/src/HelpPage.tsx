import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { helpMachine } from "./helpMachine";

export function HelpPage({ actor }: { actor: ActorRefFrom<typeof helpMachine> }) {
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;
  const search = snapshot.value.search;
  const item = snapshot.value.item;
  const send = actor.send;

  const results = context.results && (
    <>
      <p>
        {context.results.hits.length} results for {context.results.q}
      </p>
      <ul>
        {context.results.hits.map(hit => {
          const selected = hit.id === context.selectedId;
          return (
            <li key={hit.id} data-testid="hit">
              <button
                type="button"
                aria-pressed={selected}
                style={{ display: "block", width: "100%", textAlign: "left" }}
                onClick={() => send({ type: "hit.select", id: hit.id })}
              >
                {selected ? "> " : ""}
                {hit.name}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );

  return (
    <div className="help">
      <label>
        Search help{" "}
        <input
          data-testid="query"
          type="search"
          value={context.query}
          onChange={e => send({ type: "query.change", value: e.target.value })}
        />
      </label>
      <section data-testid="results" aria-label="Results" aria-busy={search === "searching"}>
        {search === "tooShort" && <p>too short: {context.query}</p>}
        {search === "searching" && <p>searching…</p>}
        {search === "failed" && <p role="alert">search failed: {context.searchError}</p>}
        {(search === "searching" || search === "ready") && results}
      </section>
      <section data-testid="item" aria-label="Help item" aria-busy={item === "loading"}>
        {(item === "none" || item === "starting") && <p>pick a result</p>}
        {item === "loading" && <p>loading…</p>}
        {item === "loaded" && context.item && (
          <>
            <h2>{context.item.name}</h2>
            <p>{context.item.blurb}</p>
          </>
        )}
        {item === "notFound" && <p>item {context.selectedId} not found</p>}
        {item === "failed" && (
          <>
            <p role="alert">failed: {context.itemError}</p>
            <button type="button" data-testid="retry-item" onClick={() => send({ type: "item.retry" })}>
              retry
            </button>
          </>
        )}
      </section>
    </div>
  );
}
