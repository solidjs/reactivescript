import { useState } from "react";
import Archive from "./Archive";
import Board from "./Board";

type Tab = "board" | "archive";

const CSS = `
:root {
  --bg: #f6f7f9; --panel: #ffffff; --text: #1d2430; --muted: #667085; --line: #d9dde4;
  --accent: #3559e0; --accent-soft: #e8edfd; --error: #b42318; --error-soft: #fdecea;
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #14171c; --panel: #1d2128; --text: #e6e9ee; --muted: #9aa3b2; --line: #333a45;
    --accent: #8aa4ff; --accent-soft: #263055; --error: #ff8a80; --error-soft: #3a1f1f;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
button, input { font: inherit; color: inherit; }
button { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 4px 10px; cursor: pointer; }
button:hover:not(:disabled) { border-color: var(--accent); }
button:disabled { opacity: .45; cursor: not-allowed; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
input { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 4px 8px; min-width: 0; flex: 1; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin-bottom: 16px; }
.tabs button { border: none; border-bottom: 2px solid transparent; border-radius: 0; background: none; padding: 8px 14px; }
.tabs button[aria-selected="true"] { border-bottom-color: var(--accent); color: var(--accent); font-weight: 600; }
h2 { font-size: 15px; margin: 0 0 8px; }
h3 { font-size: 13px; margin: 16px 0 6px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
.muted { color: var(--muted); margin: 4px 0; }
.error { color: var(--error); margin: 4px 0; }
.errors .error { background: var(--error-soft); padding: 6px 10px; border-radius: 6px; }
.board-page { display: grid; grid-template-columns: 1fr 320px; gap: 16px; align-items: start; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 900px) { .board-page { grid-template-columns: 1fr; } }
@media (max-width: 640px) { .columns { grid-template-columns: 1fr; } }
.column, .detail, .archive-page { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px; }
.wip { font-size: 12px; color: var(--muted); margin: -4px 0 6px; }
.wip.full { color: var(--error); }
.cards, .items, .archived-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.card-row { display: flex; flex-direction: column; gap: 4px; border: 1px solid var(--line); border-radius: 8px; padding: 8px; background: var(--bg); }
.card-row.selected { border-color: var(--accent); background: var(--accent-soft); }
.card-row.pending { opacity: .65; border-style: dashed; }
.card { text-align: left; border: none; background: none; padding: 0; overflow-wrap: anywhere; }
.moves { display: flex; gap: 4px; flex-wrap: wrap; }
.move { font-size: 12px; padding: 1px 6px; }
.inline-form { display: flex; gap: 6px; margin-top: 10px; }
.error-box { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.detail h2 { overflow-wrap: anywhere; }
.danger { margin-top: 10px; color: var(--error); }
.item-row, .archived-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.item { overflow-wrap: anywhere; }
.item.done { color: var(--muted); }
.item-row.pending { opacity: .65; }
`;

export default function App() {
  const [tab, setTab] = useState<Tab>("board");
  return (
    <div className="app">
      <style>{CSS}</style>
      <nav className="tabs" role="tablist" aria-label="Pages">
        <button
          type="button"
          role="tab"
          data-testid="tab-board"
          aria-selected={tab === "board"}
          onClick={() => setTab("board")}
        >
          Board
        </button>
        <button
          type="button"
          role="tab"
          data-testid="tab-archive"
          aria-selected={tab === "archive"}
          onClick={() => setTab("archive")}
        >
          Archive
        </button>
      </nav>
      <main>{tab === "board" ? <Board /> : <Archive />}</main>
    </div>
  );
}
