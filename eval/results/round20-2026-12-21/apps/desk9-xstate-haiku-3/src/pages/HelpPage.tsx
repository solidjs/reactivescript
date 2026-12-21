import { useMachine } from "@xstate/react";
import { helpMachine, type HelpSeed } from "../machines/helpMachine";

export function HelpPage({ seed }: { seed: HelpSeed }) {
  const [snap, send] = useMachine(helpMachine, { input: seed });
  const c = snap.context;
  const searching = snap.matches({ results: "searching" });
  const shown = snap.matches({ results: "shown" });

  return (
    <div>
      <label>
        Search{" "}
        <input
          data-testid="query"
          value={c.query}
          onChange={(e) => send({ type: "query.set", value: e.target.value })}
        />
      </label>

      <section data-testid="results" aria-label="Results" aria-live="polite">
        {snap.matches({ results: "tooShort" }) && <p>{`too short: ${c.query}`}</p>}
        {searching && <p>searching…</p>}
        {snap.matches({ results: "failed" }) && <p>{`search failed: ${c.resultsError}`}</p>}
        {shown && <p>{`${c.hits.length} results for ${c.query}`}</p>}
        {(shown || searching) && (
          <ul>
            {c.hits.map((hit) => (
              <li key={hit.id}>
                <button type="button" data-testid="hit" onClick={() => send({ type: "hit.select", id: hit.id })}>
                  {`${hit.id === c.selected ? "> " : ""}${hit.name}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section data-testid="item" aria-label="Item">
        {snap.matches({ item: "none" }) && <p>pick a result</p>}
        {snap.matches({ item: "loading" }) && <p>loading…</p>}
        {snap.matches({ item: "shown" }) && c.item && (
          <>
            <h3>{c.item.name}</h3>
            <p>{c.item.blurb}</p>
          </>
        )}
        {snap.matches({ item: "notFound" }) && <p>{`item ${c.selected} not found`}</p>}
        {snap.matches({ item: "failed" }) && (
          <>
            <p>{`failed: ${c.itemError}`}</p>
            <button type="button" data-testid="retry-item" onClick={() => send({ type: "item.retry" })}>
              retry
            </button>
          </>
        )}
      </section>
    </div>
  );
}
