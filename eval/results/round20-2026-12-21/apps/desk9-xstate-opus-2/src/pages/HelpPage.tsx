import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { helpMachine } from "../machines/help";

type HelpActor = ActorRefFrom<typeof helpMachine>;

export function HelpPage({ actor }: { actor: HelpActor }) {
  const snapshot = useSelector(actor, (s) => s);
  const ctx = snapshot.context;
  const send = actor.send;

  const searching = snapshot.matches({ search: "searching" });
  let results = null;
  if (snapshot.matches({ search: "short" })) {
    results = <p className="muted">too short: {ctx.query}</p>;
  } else if (snapshot.matches({ search: "failed" })) {
    results = <p className="error">search failed: {ctx.searchError}</p>;
  } else if (ctx.results !== null && !snapshot.matches({ search: "idle" })) {
    results = (
      <>
        <p className="muted">
          {ctx.results.length} results for {ctx.resultsQuery}
        </p>
        <ul className="hits">
          {ctx.results.map((hit) => {
            const selected = hit.id === ctx.selectedId;
            return (
              <li key={hit.id}>
                <button
                  data-testid="hit"
                  className={selected ? "hit selected" : "hit"}
                  aria-current={selected ? "true" : undefined}
                  onClick={() => send({ type: "hit.select", id: hit.id })}
                >
                  {selected ? `> ${hit.name}` : hit.name}
                </button>
              </li>
            );
          })}
        </ul>
      </>
    );
  }

  let item;
  if (snapshot.matches({ item: "loading" })) {
    item = <p className="muted">loading…</p>;
  } else if (snapshot.matches({ item: "loaded" }) && ctx.item) {
    item = (
      <>
        <h2>{ctx.item.name}</h2>
        <p>{ctx.item.blurb}</p>
      </>
    );
  } else if (snapshot.matches({ item: "missing" })) {
    item = <p className="error">item {ctx.selectedId} not found</p>;
  } else if (snapshot.matches({ item: "failed" })) {
    item = (
      <>
        <p className="error">failed: {ctx.itemError}</p>
        <button data-testid="retry-item" onClick={() => send({ type: "item.retry" })}>
          retry
        </button>
      </>
    );
  } else {
    item = <p className="muted">pick a result</p>;
  }

  return (
    <div className="help-page">
      <div className="toolbar">
        <input
          data-testid="query"
          type="search"
          aria-label="Search help"
          placeholder="Search help"
          value={ctx.query}
          onChange={(e) => send({ type: "query.change", value: e.target.value })}
        />
      </div>
      <div className="columns">
        <section className="panel" data-testid="results" aria-label="Results" aria-busy={searching}>
          {searching && <p className="muted">searching…</p>}
          {results}
        </section>
        <section className="panel" data-testid="item" aria-label="Help item">
          {item}
        </section>
      </div>
    </div>
  );
}
