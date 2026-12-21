import { useMachine } from '@xstate/react';
import { archiveMachine } from './archiveMachine';

export default function ArchivePage() {
  const [snap, send] = useMachine(archiveMachine);
  const ctx = snap.context;
  return (
    <section>
      <h2>Archive</h2>
      <div data-testid="archived">
        {snap.matches('loading') && <p>loading archive</p>}
        {snap.matches('failed') && <p>{ctx.error}</p>}
        {snap.matches('ready') || snap.matches('loading') ? (
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {ctx.rows.map(row => (
              <li key={row.id} style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
                <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>
                <button type="button" data-testid="restore" onClick={() => send({ type: 'RESTORE', id: row.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {ctx.restoreError && <p data-testid="restore-error">{ctx.restoreError}</p>}
    </section>
  );
}
