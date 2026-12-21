import type { ReactNode } from 'react';
import { useActorRef, useSelector } from '@xstate/react';
import type { HelpSeed } from './deskMachine';
import { helpMachine } from './helpMachine';

export function HelpPage({ seed }: { seed: HelpSeed | undefined }) {
  const help = useActorRef(helpMachine, {
    input: { query: seed?.query ?? '', selectedId: seed?.id },
  });
  const { query, selectedId, results, item } = useSelector(help, (s) => s.context);

  let resultsView: ReactNode = null;
  if (results.status === 'short') {
    resultsView = <p>{`too short: ${query}`}</p>;
  } else if (results.status === 'failed') {
    resultsView = <p>{`search failed: ${results.message}`}</p>;
  } else if (results.status === 'searching' || results.status === 'ok') {
    resultsView = (
      <>
        {results.status === 'searching' && <p>searching…</p>}
        {results.hits.length > 0 || results.status === 'ok' ? (
          <>
            <p>{`${results.hits.length} results for ${results.resultsFor}`}</p>
            <ul>
              {results.hits.map((h) => (
                <li key={h.id}>
                  <button type="button" data-testid="hit" onClick={() => help.send({ type: 'SELECT_HIT', id: h.id })}>
                    {selectedId === h.id ? `> ${h.name}` : h.name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </>
    );
  }

  let itemView: ReactNode;
  if (item.status === 'idle') {
    itemView = <p>pick a result</p>;
  } else if (item.status === 'loading') {
    itemView = <p>loading…</p>;
  } else if (item.status === 'notFound') {
    itemView = <p>{`item ${selectedId} not found`}</p>;
  } else if (item.status === 'failed') {
    itemView = (
      <>
        <p>{`failed: ${item.message}`}</p>
        <button type="button" data-testid="retry-item" onClick={() => help.send({ type: 'RETRY_ITEM' })}>
          retry
        </button>
      </>
    );
  } else {
    itemView = (
      <>
        <h2>{item.item?.name}</h2>
        <p>{item.item?.blurb}</p>
      </>
    );
  }

  return (
    <section className="help">
      <label>
        Search help{' '}
        <input
          data-testid="query"
          value={query}
          onChange={(e) => help.send({ type: 'QUERY', value: e.target.value })}
        />
      </label>
      <div data-testid="results">{resultsView}</div>
      <div data-testid="item">{itemView}</div>
    </section>
  );
}
