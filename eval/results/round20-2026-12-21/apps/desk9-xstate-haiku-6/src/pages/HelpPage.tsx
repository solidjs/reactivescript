import { useMachine } from "@xstate/react";
import { helpMachine, type HelpSeed } from "../machines/help";

type Props = { seed: HelpSeed | null };

export function HelpPage({ seed }: Props) {
  const [state, send] = useMachine(helpMachine, { input: { seed } });
  const { query, hits, searchError, selectedId, item, itemError } = state.context;
  const showHits = state.matches({ search: { session: "searching" } }) || state.matches({ search: { session: "done" } });

  return (
    <div className="help">
      <label>
        Search help
        <input
          data-testid="query"
          value={query}
          onChange={(e) => send({ type: "QUERY", q: e.target.value })}
        />
      </label>

      <div className="split">
        <section data-testid="results" aria-label="Results">
          {state.matches({ search: { session: "short" } }) && <p>{`too short: ${query}`}</p>}
          {state.matches({ search: { session: "searching" } }) && <p>searching…</p>}
          {state.matches({ search: { session: "done" } }) && <p>{`${hits.length} results for ${query}`}</p>}
          {state.matches({ search: { session: "failed" } }) && <p>{`search failed: ${searchError}`}</p>}
          {showHits && (
            <ul>
              {hits.map((hit) => (
                <li
                  key={hit.id}
                  data-testid="hit"
                  role="button"
                  tabIndex={0}
                  onClick={() => send({ type: "SELECT_HIT", id: hit.id })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") send({ type: "SELECT_HIT", id: hit.id });
                  }}
                >
                  {`${hit.id === selectedId ? "> " : ""}${hit.name}`}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section data-testid="item" aria-label="Help item">
          {state.matches({ item: { box: "none" } }) && <p>pick a result</p>}
          {state.matches({ item: { box: "loading" } }) && <p>loading…</p>}
          {state.matches({ item: { box: "shown" } }) && item && (
            <>
              <h2>{item.name}</h2>
              <p>{item.blurb}</p>
            </>
          )}
          {state.matches({ item: { box: "notFound" } }) && <p>{`item ${selectedId} not found`}</p>}
          {state.matches({ item: { box: "failed" } }) && (
            <>
              <p>{`failed: ${itemError}`}</p>
              <button type="button" data-testid="retry-item" onClick={() => send({ type: "RETRY_ITEM" })}>
                retry
              </button>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
