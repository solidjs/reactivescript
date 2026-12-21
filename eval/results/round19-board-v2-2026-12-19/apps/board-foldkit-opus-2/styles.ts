export const STYLES = `
:root { color-scheme: light dark; --bg: #f6f7f9; --panel: #fff; --text: #1d2330; --muted: #667085; --line: #d9dde3; --accent: #3557d4; --danger: #b42318; }
@media (prefers-color-scheme: dark) { :root { --bg: #14161b; --panel: #1d2027; --text: #e6e8ec; --muted: #98a2b3; --line: #2f343d; --accent: #8aa2ff; --danger: #f97066; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.4 system-ui, sans-serif; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tab { padding: 6px 14px; border: 1px solid var(--line); background: var(--panel); color: var(--text); border-radius: 6px; cursor: pointer; }
.tab.open { border-color: var(--accent); color: var(--accent); font-weight: 600; }
.board { display: grid; grid-template-columns: minmax(0, 3fr) minmax(240px, 1fr); gap: 16px; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 800px) { .board, .columns { grid-template-columns: minmax(0, 1fr); } }
.column, .detail, .archive-page { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
h2 { font-size: 15px; margin: 0 0 10px; }
.cards, .items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.row { display: flex; align-items: center; gap: 6px; }
.row.pending { opacity: 0.6; }
.card { flex: 1; text-align: left; padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--text); font: inherit; cursor: pointer; overflow-wrap: anywhere; }
.row.selected .card { border-color: var(--accent); }
.moves { display: flex; gap: 2px; }
button { font: inherit; }
button:disabled { opacity: 0.4; cursor: not-allowed; }
.move { width: 26px; height: 26px; padding: 0; border: 1px solid var(--line); background: var(--panel); color: var(--text); border-radius: 4px; cursor: pointer; }
.inline-form { display: flex; gap: 6px; margin-top: 10px; }
.inline-form input { flex: 1; min-width: 0; padding: 5px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--text); }
.status { color: var(--muted); }
.error { color: var(--danger); }
.where { color: var(--muted); margin: 0 0 8px; }
.checklist { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 10px; }
`
