import { useMachine } from "@xstate/react";
import { setup } from "xstate";
import ArchivePage from "./ArchivePage";
import BoardPage from "./BoardPage";

/** which page is open; each page's own machine lives only while its page is on screen */
const tabsMachine = setup({
  types: { events: {} as { type: "OPEN_BOARD" } | { type: "OPEN_ARCHIVE" } },
}).createMachine({
  id: "tabs",
  initial: "board",
  states: {
    board: { on: { OPEN_ARCHIVE: "archive" } },
    archive: { on: { OPEN_BOARD: "board" } },
  },
});

export default function App() {
  const [snapshot, send] = useMachine(tabsMachine);
  const onBoard = snapshot.matches("board");
  return (
    <div className="app">
      <style>{CSS}</style>
      <nav className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={onBoard} data-testid="tab-board" onClick={() => send({ type: "OPEN_BOARD" })}>
          Board
        </button>
        <button type="button" role="tab" aria-selected={!onBoard} data-testid="tab-archive" onClick={() => send({ type: "OPEN_ARCHIVE" })}>
          Archive
        </button>
      </nav>
      {onBoard ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}

const CSS = `
.app { font-family: system-ui, sans-serif; padding: 16px; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs [aria-selected="true"] { font-weight: bold; }
.board-page { display: grid; grid-template-columns: 1fr 320px; gap: 16px; }
.columns { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.column { border: 1px solid #ccc; border-radius: 6px; padding: 8px; }
.cards { list-style: none; padding: 0; margin: 0; }
.card-row { display: flex; gap: 6px; align-items: center; padding: 4px 0; }
.card { cursor: pointer; flex: 1; }
.card-row.selected .card { font-weight: bold; }
.card-row.adding .card { opacity: 0.6; cursor: default; }
.messages { grid-column: 1 / -1; }
.error { color: #b00020; }
.detail { border: 1px solid #ccc; border-radius: 6px; padding: 8px; }
.checklist ul { list-style: none; padding: 0; }
@media (max-width: 800px) { .board-page, .columns { grid-template-columns: 1fr; } }
`;
