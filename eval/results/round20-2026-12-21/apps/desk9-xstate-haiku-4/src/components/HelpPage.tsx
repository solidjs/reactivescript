import { useMemo } from 'react';
import { useActorRef, useSelector } from '@xstate/react';
import { helpMachine } from '../machines/help';
import type { HelpSeed } from '../machines/app';

export default function HelpPage({ seed }: { seed: HelpSeed | undefined }) {
  const query = seed?.query;
  const selectId = seed?.id;
  const input = useMemo(() => ({ query, selectId }), [query, selectId]);
  const actor = useActorRef(helpMachine, { input });
  const snap = useSelector(actor, (s) => s);
  const ctx = snap.context;

  const searching = snap.matches({ search: 'searching' });
  const showResults = snap.matches({ search: 'ready' }) || searching;
  const itemLoading = snap.matches({ item: 'loading' });
  const itemLoaded = snap.matches({ item: 'loaded' });
  const itemNotFound = snap.matches({ item: 'notFound' });
  const itemFailed = snap.matches({ item: 'failed' });

  return (
    <section aria-label="Help">
      <label>
        Search{' '}
        <input
          data-testid="query"
          value={ctx.query}
          onChange={(e) => actor.send({ type: 'QUERY', value: e.target.value })}
        />
      </label>

      <div data-testid="results">
        {snap.matches({ search: 'tooShort' }) ? <p>{`too short: ${ctx.query}`}</p> : null}
        {searching ? <p>searching…</p> : null}
        {showResults && ctx.results.length > 0 ? (
          <>
            <p>{`${ctx.results.length} results for ${ctx.resultsFor}`}</p>
            <ul>
              {ctx.results.map((h) => {
                const isSelected = h.id === ctx.selectedId;
                return (
                  <li
                    key={h.id}
                    data-testid="hit"
                    role="button"
                    tabIndex={0}
                    onClick={() => actor.send({ type: 'SELECT', id: h.id })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') actor.send({ type: 'SELECT', id: h.id });
                    }}
                  >
                    {isSelected ? `> ${h.name}` : h.name}
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
        {snap.matches({ search: 'failed' }) ? <p>{ctx.searchError}</p> : null}
      </div>

      <section data-testid="item">
        {ctx.selectedId === undefined ? <p>pick a result</p> : null}
        {itemLoading ? <p>loading…</p> : null}
        {itemLoaded && ctx.item ? (
          <>
            <h3>{ctx.item.name}</h3>
            <p>{ctx.item.blurb}</p>
          </>
        ) : null}
        {itemNotFound ? <p>{`item ${ctx.selectedId} not found`}</p> : null}
        {itemFailed ? (
          <>
            <p>{ctx.itemError}</p>
            <button type="button" data-testid="retry-item" onClick={() => actor.send({ type: 'RETRY_ITEM' })}>
              retry
            </button>
          </>
        ) : null}
      </section>
    </section>
  );
}
