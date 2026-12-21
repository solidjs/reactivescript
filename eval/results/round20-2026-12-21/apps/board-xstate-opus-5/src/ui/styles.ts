export const styles = `
:root { color-scheme: light dark; --bg: #f6f7f9; --panel: #fff; --text: #1d2330; --muted: #6b7280; --line: #d9dde4; --accent: #2f6fde; --danger: #c0392b; }
@media (prefers-color-scheme: dark) { :root { --bg: #15181e; --panel: #1f232b; --text: #e6e8ec; --muted: #9aa1ad; --line: #343a45; --accent: #6b9cff; --danger: #ff7a6b; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.4 system-ui, sans-serif; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin-bottom: 16px; }
.tabs button { border: 0; background: none; color: var(--muted); padding: 8px 14px; cursor: pointer; border-bottom: 2px solid transparent; font: inherit; }
.tabs button[aria-selected="true"] { color: var(--text); border-bottom-color: var(--accent); }
.board { display: grid; grid-template-columns: 1fr 320px; gap: 16px; align-items: start; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 900px) { .board, .columns { grid-template-columns: 1fr; } }
.column, .detail, .archive-page { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
h2 { font-size: 15px; margin: 0 0 8px; }
h3 { font-size: 13px; margin: 16px 0 6px; color: var(--muted); }
ul { list-style: none; margin: 0; padding: 0; }
.card-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 6px; border: 1px solid var(--line); border-radius: 6px; margin-bottom: 6px; }
.card-row.selected { border-color: var(--accent); }
.card-row.pending { opacity: .6; }
.card { flex: 1 1 100%; text-align: left; background: none; border: 0; color: inherit; font: inherit; padding: 2px; cursor: pointer; }
.card:disabled { cursor: default; }
.moves { display: flex; gap: 4px; }
button { font: inherit; font-size: 12px; padding: 3px 8px; border: 1px solid var(--line); border-radius: 4px; background: var(--bg); color: var(--text); cursor: pointer; }
button:disabled { opacity: .45; cursor: not-allowed; }
button.danger { color: var(--danger); }
input { font: inherit; padding: 4px 6px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); color: var(--text); min-width: 0; flex: 1; }
form, .row { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
.items li { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 3px 0; }
.items li.pending { opacity: .6; }
.muted { color: var(--muted); }
.error { color: var(--danger); margin: 6px 0; }
.add-card .error { flex-basis: 100%; }
`;
