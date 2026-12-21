import { useMachine } from '@xstate/react';
import { useEffect, useState } from 'react';
import {
  COLUMNS,
  COLUMN_NAME,
  boardMachine,
  moveButton,
  selectedCardOf,
} from './boardMachine';
import type { BoardCard, BoardContext, BoardEvent, Dir } from './boardMachine';
import type { Column } from './api.js';

const DIRS: Dir[] = ['left', 'right', 'up', 'down'];

type Send = (event: BoardEvent) => void;

function countsOf(ctx: BoardContext, card: BoardCard): { done: number; total: number } {
  if (card.id !== null && card.id === ctx.selectedId && ctx.checklist.status === 'ready') {
    return {
      done: ctx.checklist.items.filter(i => i.done).length,
      total: ctx.checklist.items.length,
    };
  }
  return { done: card.done, total: card.total };
}

export default function BoardPage() {
  const [snap, send] = useMachine(boardMachine);
  const ctx = snap.context;
  const phases = snap.value as { columns: Record<Column, string> };
  const selected = selectedCardOf(ctx);
  const selectedColumn = selected ? COLUMNS.find(c => ctx.cols[c].includes(selected)) : undefined;

  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible') send({ type: 'REFRESH_BOARD' });
    };
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('focus', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, [send]);

  return (
    <div>
      {ctx.moveError && <p data-testid="move-error">{ctx.moveError}</p>}
      {ctx.archiveError && <p data-testid="archive-error">{ctx.archiveError}</p>}
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        {COLUMNS.map(column => {
          const phase = phases.columns[column];
          const loaded = phase === 'ready' || phase === 'refreshing';
          const cards = ctx.cols[column];
          return (
            <section key={column} data-testid={`col-${column}`} style={{ flex: 1, minWidth: 0 }}>
              <h2 data-testid={`head-${column}`}>
                {loaded ? `${COLUMN_NAME[column]} (${cards.length})` : COLUMN_NAME[column]}
              </h2>
              {phase === 'loading' && <p>loading</p>}
              {phase === 'failed' && (
                <p>
                  {`error: ${ctx.colError[column] ?? ''}`}{' '}
                  <button type="button" data-testid={`retry-${column}`} onClick={() => send({ type: 'RETRY', column })}>
                    retry
                  </button>
                </p>
              )}
              {loaded && (
                <ul style={{ listStyle: 'none', padding: 0 }}>
                  {cards.map(card => (
                    <CardRow key={card.key} ctx={ctx} card={card} send={send} />
                  ))}
                </ul>
              )}
              {column === 'todo' && <AddCard ready={loaded} error={ctx.addError} send={send} />}
            </section>
          );
        })}
      </div>
      <Detail
        key={ctx.selectedId ?? 'none'}
        ctx={ctx}
        card={selected}
        column={selectedColumn}
        send={send}
      />
    </div>
  );
}

function CardRow({ ctx, card, send }: { ctx: BoardContext; card: BoardCard; send: Send }) {
  const counts = countsOf(ctx, card);
  return (
    <li style={{ display: 'flex', gap: 4, alignItems: 'center', marginBottom: 4 }}>
      {card.id === null ? (
        <span data-testid="card">{`${card.title} (adding…)`}</span>
      ) : (
        <button
          type="button"
          data-testid="card"
          onClick={() => send({ type: 'SELECT', key: card.key })}
        >
          {`#${card.id} ${card.title} · ${counts.done}/${counts.total}`}
        </button>
      )}
      {DIRS.map(dir => {
        const state = moveButton(ctx.cols, card.key, dir);
        if (state === 'hidden') return null;
        return (
          <button
            key={dir}
            type="button"
            data-testid={dir}
            disabled={state === 'disabled'}
            onClick={() => send({ type: 'MOVE', key: card.key, dir })}
          >
            {dir}
          </button>
        );
      })}
    </li>
  );
}

function AddCard({ ready, error, send }: { ready: boolean; error: string | null; send: Send }) {
  const [title, setTitle] = useState('');
  return (
    <form
      onSubmit={event => {
        event.preventDefault();
        const next = title.trim();
        if (next === '') return;
        send({ type: 'ADD_CARD', title: next });
        setTitle('');
      }}
    >
      <input data-testid="new-card" value={title} onChange={e => setTitle(e.target.value)} />
      <button type="submit" data-testid="add-card" disabled={!ready}>
        add
      </button>
      {error && <p data-testid="add-error">{error}</p>}
    </form>
  );
}

function Detail({
  ctx,
  card,
  column,
  send,
}: {
  ctx: BoardContext;
  card: BoardCard | null;
  column: Column | undefined;
  send: Send;
}) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  if (card === null || column === undefined) {
    return (
      <section data-testid="detail">
        <p>select a card</p>
      </section>
    );
  }
  const { status, items, error } = ctx.checklist;
  const done = items.filter(i => i.done).length;
  return (
    <section data-testid="detail" style={{ marginTop: 16 }}>
      <h2>{`#${card.id} ${card.title}`}</h2>
      <p>{`in ${COLUMN_NAME[column]}`}</p>
      <div>
        <input data-testid="title-input" value={title} onChange={e => setTitle(e.target.value)} />
        <button
          type="button"
          data-testid="rename"
          onClick={() => {
            const next = title.trim();
            if (next === '') return;
            send({ type: 'RENAME', title: next });
            setTitle('');
          }}
        >
          rename
        </button>
        <button type="button" data-testid="archive" onClick={() => send({ type: 'ARCHIVE' })}>
          archive
        </button>
      </div>
      {ctx.renameError && <p>{ctx.renameError}</p>}
      <section data-testid="checklist">
        {status === 'loading' && <p>loading checklist</p>}
        {status === 'error' && <p>{`checklist error: ${error ?? ''}`}</p>}
        {status === 'ready' && (
          <>
            <ul style={{ listStyle: 'none', padding: 0 }}>
              {items.map(item => (
                <li key={item.key} style={{ display: 'flex', gap: 4 }}>
                  <span data-testid="item">
                    {`${item.done ? '[x]' : '[ ]'} ${item.text}${item.id === null ? ' (adding…)' : ''}`}
                  </span>
                  {item.id !== null && (
                    <button type="button" data-testid="toggle" onClick={() => send({ type: 'TOGGLE_ITEM', key: item.key })}>
                      toggle
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">{`${done}/${items.length} done`}</p>
          </>
        )}
      </section>
      <div>
        <input data-testid="item-input" value={text} onChange={e => setText(e.target.value)} />
        <button
          type="button"
          data-testid="add-item"
          disabled={status !== 'ready'}
          onClick={() => {
            const next = text.trim();
            if (next === '') return;
            send({ type: 'ADD_ITEM', text: next });
            setText('');
          }}
        >
          add item
        </button>
      </div>
      {ctx.itemError && <p>{ctx.itemError}</p>}
    </section>
  );
}
