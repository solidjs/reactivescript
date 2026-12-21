export const CSS = `
:root { color-scheme: light dark; --bg: #f6f7f9; --panel: #fff; --text: #1d2330; --muted: #667085; --line: #d9dde5; --accent: #3a63d8; --danger: #c4372c; }
@media (prefers-color-scheme: dark) { :root { --bg: #15181e; --panel: #1e222a; --text: #e6e8ee; --muted: #98a2b3; --line: #343a46; --accent: #7b9cff; --danger: #ff7b70; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.4 system-ui, sans-serif; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs button[aria-selected="true"] { border-color: var(--accent); color: var(--accent); font-weight: 600; }
button { font: inherit; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--text); cursor: pointer; }
button:disabled { opacity: .45; cursor: not-allowed; }
button.danger { color: var(--danger); }
input { font: inherit; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--text); min-width: 0; flex: 1; }
.board { display: grid; grid-template-columns: 3fr 1fr; gap: 16px; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 800px) { .board, .columns { grid-template-columns: 1fr; } }
.column, .detail, .archive-page { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
h2 { font-size: 15px; margin: 0 0 8px; }
.cards, .items, .archived-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.card-row { border: 1px solid var(--line); border-radius: 6px; padding: 6px; }
.card-row.selected { border-color: var(--accent); }
.card-row.pending { opacity: .6; }
.card { cursor: pointer; overflow-wrap: anywhere; }
.moves { display: flex; gap: 4px; margin-top: 4px; flex-wrap: wrap; }
.moves button { padding: 0 6px; font-size: 12px; }
.new-card, .row { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
.new-card .error { flex-basis: 100%; }
.item-row { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
.checklist { margin-top: 12px; }
.muted { color: var(--muted); }
.error { color: var(--danger); margin: 4px 0; }
`;
