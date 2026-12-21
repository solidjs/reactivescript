import { useMachine } from "@xstate/react";
import type { HelpIntent } from "../machines/app.js";
import { helpMachine } from "../machines/help.js";

export function HelpPage({ intent }: { intent: HelpIntent | null }) {
  const [snap, send] = useMachine(helpMachine, {
    input: { query: intent?.query ?? "", hitId: intent?.hitId ?? null },
  });
  const c = snap.context;
  const hits = c.hits;
  const selected = c.selectedId;

  const hitList = (
    <ul>
      {hits.map((hit) => (
        <li key={hit.id}>
          <button
            type="button"
            data-testid="hit"
            onClick={() => send({ type: "SELECT_HIT", id: hit.id })}
          >
            {`${hit.id === selected ? "> " : ""}${hit.name}`}
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <section>
      <label>
        Search{" "}
        <input data-testid="query" value={c.query} onChange={(e) => send({ type: "QUERY", value: e.target.value })} />
      </label>

      <div data-testid="results">
        {snap.matches({ results: "short" }) && <p>{`too short: ${c.query}`}</p>}
        {snap.matches({ results: "searching" }) && (
          <>
            <p>searching…</p>
            {hitList}
          </>
        )}
        {snap.matches({ results: "ready" }) && (
          <>
            <p>{`${hits.length} results for ${c.query}`}</p>
            {hitList}
          </>
        )}
        {snap.matches({ results: "failed" }) && <p>{`search failed: ${c.resultsError ?? ""}`}</p>}
      </div>

      <div data-testid="item">
        {snap.matches({ item: "none" }) && <p>pick a result</p>}
        {snap.matches({ item: "loading" }) && <p>loading…</p>}
        {snap.matches({ item: "notFound" }) && <p>{`item ${selected ?? ""} not found`}</p>}
        {snap.matches({ item: "failed" }) && (
          <>
            <p>{`failed: ${c.itemError ?? ""}`}</p>
            <button type="button" data-testid="retry-item" onClick={() => send({ type: "RETRY_ITEM" })}>
              retry
            </button>
          </>
        )}
        {c.item && snap.matches({ item: "ready" }) && (
          <>
            <h2>{c.item.name}</h2>
            <p>{c.item.blurb}</p>
          </>
        )}
      </div>
    </section>
  );
}
