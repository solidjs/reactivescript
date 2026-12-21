import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";

const css = `
:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
body { margin: 0; }
.app { padding: 16px; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs button[aria-selected="true"] { font-weight: 600; text-decoration: underline; }
.board-page { display: grid; grid-template-columns: 1fr; gap: 16px; }
@media (min-width: 900px) { .board-page { grid-template-columns: 3fr 1fr; } .messages { grid-column: 1; } .detail { grid-column: 2; grid-row: 1 / span 2; } }
.board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.column, .detail { border: 1px solid #8884; border-radius: 8px; padding: 8px 12px; }
.column h2, .detail h2 { font-size: 1rem; margin: 4px 0 8px; }
.cards, .items { list-style: none; margin: 0; padding: 0; }
.card-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: 0 0 6px; }
.card-row.selected .card { outline: 2px solid #4a7dff; }
.card { flex: 1 1 100%; text-align: left; padding: 6px 8px; border: 1px solid #8886; border-radius: 6px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.pending .card { opacity: .6; cursor: default; }
.moves button { font-size: .8rem; }
.add, .rename { display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0; }
.error { color: #d33; }
.muted { opacity: .7; }
.item-row { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; }
`;

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const onBoard = snapshot.matches("board");
  return (
    <div className="app">
      <style>{css}</style>
      <nav className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={onBoard} data-testid="tab-board" onClick={() => send({ type: "open.board" })}>
          Board
        </button>
        <button type="button" role="tab" aria-selected={!onBoard} data-testid="tab-archive" onClick={() => send({ type: "open.archive" })}>
          Archive
        </button>
      </nav>
      <main>{onBoard ? <BoardPage /> : <ArchivePage />}</main>
    </div>
  );
}
