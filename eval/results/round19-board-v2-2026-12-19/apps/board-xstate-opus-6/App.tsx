import { useMachine, useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { Column } from "./api";
import { appMachine } from "./appMachine";
import { archiveMachine, visibleArchive } from "./archiveMachine";
import { blockedByWip, boardMachine, moveTarget, type Direction } from "./boardMachine";
import { COLUMNS, COLUMN_NAMES, findCard, view, type CardView } from "./boardModel";

type BoardRef = ActorRefFrom<typeof boardMachine>;
type ArchiveRef = ActorRefFrom<typeof archiveMachine>;

const DIRECTIONS: Direction[] = ["left", "right", "up", "down"];

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const board = snapshot.children.board;
  const archive = snapshot.children.archive;
  const onBoard = snapshot.matches("board");
  return (
    <div className="app">
      <nav className="tabs">
        <button data-testid="tab-board" aria-pressed={onBoard} onClick={() => send({ type: "tab.board" })}>
          Board
        </button>
        <button data-testid="tab-archive" aria-pressed={!onBoard} onClick={() => send({ type: "tab.archive" })}>
          Archive
        </button>
      </nav>
      {onBoard && board && <BoardPage key={board.id + board.sessionId} actor={board} />}
      {!onBoard && archive && <ArchivePage key={archive.id + archive.sessionId} actor={archive} />}
    </div>
  );
}

function BoardPage({ actor }: { actor: BoardRef }) {
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;
  const send = actor.send;
  const shown = view(context.base, context.ops);
  const ready = (col: Column) => snapshot.value[col] === "ready";

  return (
    <main className="board">
      <div className="columns" style={{ display: "flex", gap: "1rem" }}>
        {COLUMNS.map(col => {
          const state = snapshot.value[col];
          const cards = shown.cols[col];
          return (
            <section key={col} data-testid={`col-${col}`} className="column">
              <h2 data-testid={`head-${col}`}>{state === "ready" ? `${COLUMN_NAMES[col]} (${cards.length})` : COLUMN_NAMES[col]}</h2>
              {state === "loading" && <p>loading</p>}
              {state === "failed" && (
                <p>
                  <span>error: {context.colErrors[col]}</span>{" "}
                  <button data-testid={`retry-${col}`} onClick={() => send({ type: "retry", column: col })}>
                    retry
                  </button>
                </p>
              )}
              {state === "ready" && (
                <ul>
                  {cards.map(card => (
                    <CardRow
                      key={card.key}
                      card={card}
                      column={col}
                      selected={card.id !== null && card.id === context.selected}
                      buttons={DIRECTIONS.flatMap(dir => {
                        if (card.id === null) return [];
                        const target = moveTarget(shown, card.id, dir);
                        if (!target) return [];
                        const disabled = !ready(target.to) || blockedByWip(shown, col, target.to);
                        return [{ dir, disabled }];
                      })}
                      onSelect={id => send({ type: "select", id })}
                      onMove={(id, dir) => send({ type: "move", id, dir })}
                    />
                  ))}
                </ul>
              )}
              {col === "todo" && (
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    send({ type: "addCard" });
                  }}
                >
                  <input
                    data-testid="new-card"
                    placeholder="New card"
                    value={context.newCard}
                    onChange={e => send({ type: "newCard.change", value: e.target.value })}
                  />
                  <button data-testid="add-card" type="submit">
                    add
                  </button>
                  {context.addError && <p data-testid="add-error">{context.addError}</p>}
                </form>
              )}
            </section>
          );
        })}
      </div>
      {context.moveError && <p data-testid="move-error">{context.moveError}</p>}
      {context.archiveError && <p data-testid="archive-error">{context.archiveError}</p>}
      <Detail actor={actor} />
    </main>
  );
}

function CardRow(props: {
  card: CardView;
  column: Column;
  selected: boolean;
  buttons: { dir: Direction; disabled: boolean }[];
  onSelect: (id: number) => void;
  onMove: (id: number, dir: Direction) => void;
}) {
  const { card, selected, buttons, onSelect, onMove } = props;
  const id = card.id;
  if (id === null) {
    return (
      <li className="card pending">
        <span data-testid="card">{`${card.title} (adding…)`}</span>
      </li>
    );
  }
  return (
    <li className={selected ? "card selected" : "card"}>
      <span data-testid="card" role="button" tabIndex={0} onClick={() => onSelect(id)} onKeyDown={e => e.key === "Enter" && onSelect(id)}>
        {`#${id} ${card.title} · ${card.done}/${card.total}`}
      </span>{" "}
      {buttons.map(b => (
        <button key={b.dir} data-testid={b.dir} disabled={b.disabled} onClick={() => onMove(id, b.dir)}>
          {b.dir}
        </button>
      ))}
    </li>
  );
}

function Detail({ actor }: { actor: BoardRef }) {
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;
  const send = actor.send;
  const shown = view(context.base, context.ops);
  const at = context.selected === null ? null : findCard(shown, context.selected);
  const detailState = snapshot.value.detail;

  if (!at || at.card.id === null || detailState === "idle") {
    return (
      <aside data-testid="detail" className="detail">
        <p>select a card</p>
      </aside>
    );
  }
  const cardId = at.card.id;
  const list = shown.lists[cardId] ?? [];
  const listState = detailState.open;
  return (
    <aside data-testid="detail" className="detail">
      <h2>{`#${cardId} ${at.card.title}`}</h2>
      <p>{`in ${COLUMN_NAMES[at.column]}`}</p>
      <form
        onSubmit={e => {
          e.preventDefault();
          send({ type: "rename" });
        }}
      >
        <input
          data-testid="title-input"
          placeholder="New title"
          value={context.titleDraft}
          onChange={e => send({ type: "title.change", value: e.target.value })}
        />
        <button data-testid="rename" type="submit">
          rename
        </button>
      </form>
      {context.renameError && <p>{context.renameError}</p>}
      <button data-testid="archive" onClick={() => send({ type: "archive" })}>
        archive
      </button>
      <div data-testid="checklist">
        {listState === "loading" && <p>loading checklist</p>}
        {listState === "failed" && <p>{`checklist error: ${context.checklistError}`}</p>}
        {listState === "ready" && (
          <>
            <ul>
              {list.map(item => {
                const itemId = item.id;
                return (
                  <li key={item.key}>
                    <span data-testid="item">{`[${item.done ? "x" : " "}] ${item.text}${itemId === null ? " (adding…)" : ""}`}</span>
                    {itemId !== null && (
                      <>
                        {" "}
                        <button data-testid="toggle" onClick={() => send({ type: "toggle", itemId })}>
                          toggle
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            <p data-testid="progress">{`${list.filter(i => i.done).length}/${list.length} done`}</p>
          </>
        )}
      </div>
      <form
        onSubmit={e => {
          e.preventDefault();
          send({ type: "addItem" });
        }}
      >
        <input
          data-testid="item-input"
          placeholder="New item"
          value={context.itemDraft}
          onChange={e => send({ type: "item.change", value: e.target.value })}
        />
        <button data-testid="add-item" type="submit">
          add item
        </button>
      </form>
      {context.itemError && <p>{context.itemError}</p>}
    </aside>
  );
}

function ArchivePage({ actor }: { actor: ArchiveRef }) {
  const snapshot = useSelector(actor, s => s);
  const { context } = snapshot;
  const send = actor.send;
  const rows = visibleArchive(context);
  return (
    <main className="archive">
      <div data-testid="archived">
        {snapshot.matches("loading") && <p>loading archive</p>}
        {snapshot.matches("failed") && (
          <p>
            <span>{`archive error: ${context.loadError}`}</span>{" "}
            <button data-testid="retry-archive" onClick={() => send({ type: "retry" })}>
              retry
            </button>
          </p>
        )}
        {snapshot.matches("ready") && (
          <ul>
            {rows.map(row => (
              <li key={row.id}>
                <span data-testid="archived-card">{`#${row.id} ${row.title}`}</span>{" "}
                <button data-testid="restore" onClick={() => send({ type: "restore", id: row.id })}>
                  restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {context.restoreError && <p data-testid="restore-error">{context.restoreError}</p>}
    </main>
  );
}
