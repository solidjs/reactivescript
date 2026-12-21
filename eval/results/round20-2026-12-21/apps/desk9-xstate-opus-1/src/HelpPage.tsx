import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { helpMachine, MIN_QUERY } from "./machines/help";

export function HelpPage({ actor }: { actor: ActorRefFrom<typeof helpMachine> }) {
  const snapshot = useSelector(actor, s => s);
  const ctx = snapshot.context;
  const send = actor.send;

  let results = null;
  if (ctx.query.length > 0 && ctx.query.length < MIN_QUERY) {
    results = <p>{`too short: ${ctx.query}`}</p>;
  } else if (snapshot.matches({ search: "failed" })) {
    results = <p role="alert">{`search failed: ${ctx.searchError}`}</p>;
  } else if (ctx.query.length >= MIN_QUERY) {
    results = (
      <>
        {snapshot.matches({ search: "searching" }) && <p>searching…</p>}
        {ctx.results && (
          <>
            <p>{`${ctx.results.hits.length} results for ${ctx.results.q}`}</p>
            <ul>
              {ctx.results.hits.map(hit => (
                <li
                  key={hit.id}
                  data-testid="hit"
                  role="button"
                  tabIndex={0}
                  aria-pressed={hit.id === ctx.selectedId}
                  className={hit.id === ctx.selectedId ? "hit selected" : "hit"}
                  onClick={() => send({ type: "hit.select", id: hit.id })}
                  onKeyDown={e => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      send({ type: "hit.select", id: hit.id });
                    }
                  }}
                >
                  {hit.id === ctx.selectedId ? `> ${hit.name}` : hit.name}
                </li>
              ))}
            </ul>
          </>
        )}
      </>
    );
  }

  let item;
  if (snapshot.matches({ item: "loading" })) item = <p>loading…</p>;
  else if (snapshot.matches({ item: "loaded" }) && ctx.item)
    item = (
      <>
        <h2>{ctx.item.name}</h2>
        <p>{ctx.item.blurb}</p>
      </>
    );
  else if (snapshot.matches({ item: "notFound" })) item = <p>{`item ${ctx.selectedId} not found`}</p>;
  else if (snapshot.matches({ item: "failed" }))
    item = (
      <>
        <p role="alert">{`failed: ${ctx.itemError}`}</p>
        <button type="button" data-testid="retry-item" onClick={() => send({ type: "item.retry" })}>
          retry
        </button>
      </>
    );
  else item = <p>pick a result</p>;

  return (
    <div className="help">
      <section className="pane">
        <input
          data-testid="query"
          type="search"
          aria-label="Search help"
          placeholder="search help"
          value={ctx.query}
          onChange={e => send({ type: "query.change", value: e.target.value })}
        />
        <div data-testid="results">{results}</div>
      </section>
      <section className="pane" data-testid="item">
        {item}
      </section>
    </div>
  );
}
