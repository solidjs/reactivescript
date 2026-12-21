import { useMachine } from "@xstate/react";
import { setup } from "xstate";
import Archive from "./Archive";
import Board from "./Board";

/** Which page is open. Each page owns its machine, so leaving a page discards it. */
export const tabsMachine = setup({
  types: { events: {} as { type: "openBoard" } | { type: "openArchive" } },
}).createMachine({
  id: "tabs",
  initial: "board",
  states: {
    board: { on: { openArchive: "archive" } },
    archive: { on: { openBoard: "board" } },
  },
});

const CSS = `
:root { color-scheme: light dark; --bg: #f6f7f9; --panel: #fff; --text: #1d2330; --muted: #667085; --line: #d9dde5; --accent: #3056d3; --danger: #b42318; }
@media (prefers-color-scheme: dark) { :root { --bg: #14161b; --panel: #1d2028; --text: #e6e8ee; --muted: #98a1b3; --line: #343947; --accent: #7d9bff; --danger: #ff8a80; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.4 system-ui, sans-serif; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs button[aria-selected="true"] { background: var(--accent); color: #fff; border-color: var(--accent); }
button { font: inherit; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--text); cursor: pointer; }
button:disabled { opacity: .45; cursor: not-allowed; }
input { font: inherit; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--text); min-width: 0; }
h2 { font-size: 15px; margin: 0 0 8px; }
.board { display: grid; grid-template-columns: 1fr 320px; gap: 16px; align-items: start; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 900px) { .board, .columns { grid-template-columns: 1fr; } }
.column, .detail, .archive-page { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px; }
.cards, .items { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.card-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.card { flex: 1 1 auto; text-align: left; padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); }
.card.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.card.adding { opacity: .6; font-style: italic; }
.moves { display: flex; gap: 2px; }
.moves button { padding: 2px 6px; }
.add-card, .row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.add-card .error { flex-basis: 100%; }
.item-row { display: flex; align-items: center; gap: 8px; }
.item { font-family: ui-monospace, monospace; }
.item.done { color: var(--muted); }
.checklist { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 10px; }
.muted { color: var(--muted); margin: 4px 0; }
.error { color: var(--danger); margin: 4px 0; }
.danger { color: var(--danger); margin-top: 10px; }
.notices:empty { display: none; }
`;

export default function App() {
  const [snapshot, send] = useMachine(tabsMachine);
  const onBoard = snapshot.matches("board");
  return (
    <div className="app">
      <style>{CSS}</style>
      <nav className="tabs" role="tablist" aria-label="Pages">
        <button type="button" role="tab" data-testid="tab-board" aria-selected={onBoard} onClick={() => send({ type: "openBoard" })}>Board</button>
        <button type="button" role="tab" data-testid="tab-archive" aria-selected={!onBoard} onClick={() => send({ type: "openArchive" })}>Archive</button>
      </nav>
      <main>{onBoard ? <Board /> : <Archive />}</main>
    </div>
  );
}
