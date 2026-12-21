import { useActorRef, useSelector } from '@xstate/react';
import { helpMachine, type HelpInput } from '../machines/help';

/** The help catalogue. It mounts with `request` (empty when opened from the tab, the query and hit when opened from an issue). */
export function HelpPage({ request }: { request: HelpInput }) {
  const actor = useActorRef(helpMachine, { input: request });
  const state = useSelector(actor, (s) => s);
  const c = state.context;
  const send = actor.send;

  const showingResults = state.matches({ search: 'results' }) || state.matches({ search: 'searching' });

  return (
    <main>
      <input data-testid="query" value={c.query} onChange={(e) => send({ type: 'SET_QUERY', value: e.target.value })} />

      <section data-testid="results">
        {state.matches({ search: 'tooShort' }) && `too short: ${c.query}`}
        {state.matches({ search: 'searching' }) && 'searching…'}
        {state.matches({ search: 'failed' }) && `search failed: ${c.searchError}`}
        {showingResults && c.resultsFor !== '' && (
          <>
            <p>{`${c.results.length} results for ${c.resultsFor}`}</p>
            <ul>
              {c.results.map((hit) => (
                <li key={hit.id}>
                  <button data-testid="hit" onClick={() => send({ type: 'SELECT_HIT', id: hit.id })}>
                    {`${hit.id === c.selectedId ? '> ' : ''}${hit.name}`}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section data-testid="item">
        {state.matches({ item: 'none' }) && 'pick a result'}
        {state.matches({ item: 'loading' }) && 'loading…'}
        {state.matches({ item: 'shown' }) && c.item && (
          <>
            <h2>{c.item.name}</h2>
            <p>{c.item.blurb}</p>
          </>
        )}
        {state.matches({ item: 'notFound' }) && `item ${c.selectedId} not found`}
        {state.matches({ item: 'failed' }) && (
          <>
            <p>{`failed: ${c.itemError}`}</p>
            <button data-testid="retry-item" onClick={() => send({ type: 'RETRY_ITEM' })}>
              retry
            </button>
          </>
        )}
      </section>
    </main>
  );
}
