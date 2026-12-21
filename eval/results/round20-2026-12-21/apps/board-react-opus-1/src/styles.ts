export const CSS = `
:root { --bg:#f6f7f9; --panel:#fff; --text:#1d2330; --muted:#6b7280; --line:#e3e6eb; --accent:#3b5bdb; --danger:#c92a2a; --error-bg:#fff0f0; }
@media (prefers-color-scheme: dark) { :root { --bg:#14171c; --panel:#1d2128; --text:#e6e8eb; --muted:#9aa1ab; --line:#2e333b; --accent:#7c93f0; --danger:#ff6b6b; --error-bg:#3a1f22; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
.top h1 { font-size: 20px; margin: 0; }
.tabs { display: flex; gap: 4px; }
.tabs button { border: 1px solid var(--line); background: var(--panel); color: var(--text); padding: 6px 14px; border-radius: 6px; cursor: pointer; }
.tabs button[aria-selected="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }
button { font: inherit; }
button:disabled { opacity: .45; cursor: not-allowed; }
.layout { display: grid; grid-template-columns: 1fr 300px; gap: 16px; align-items: start; }
@media (max-width: 860px) { .layout { grid-template-columns: 1fr; } }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 640px) { .columns { grid-template-columns: 1fr; } }
.column, .detail, .archive section { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 12px; }
.column h2, .detail h2 { font-size: 15px; margin: 0 0 8px; }
.detail h3 { font-size: 13px; margin: 16px 0 6px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.cards, .items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.card { display: flex; flex-direction: column; gap: 4px; border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; background: var(--bg); }
.card.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.card.pending, .items .pending { opacity: .6; font-style: italic; }
.card-text { text-align: left; background: none; border: 0; padding: 0; color: inherit; cursor: pointer; overflow-wrap: anywhere; }
span.card-text { cursor: default; }
.moves { display: flex; gap: 4px; flex-wrap: wrap; }
.move, .items button, .archive li button, .error button { font-size: 12px; padding: 1px 8px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); color: var(--text); cursor: pointer; }
.archive li { flex-direction: row; justify-content: space-between; align-items: center; }
.items li { display: flex; justify-content: space-between; gap: 8px; align-items: center; font-family: ui-monospace, monospace; }
form.add, form.row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
input { flex: 1; min-width: 0; font: inherit; padding: 5px 8px; border: 1px solid var(--line); border-radius: 5px; background: var(--panel); color: var(--text); }
form button, .danger { padding: 5px 12px; border-radius: 5px; border: 1px solid var(--accent); background: var(--accent); color: #fff; cursor: pointer; }
.danger { margin-top: 8px; background: none; color: var(--danger); border-color: var(--danger); }
.muted { color: var(--muted); margin: 4px 0; }
.error { color: var(--danger); background: var(--error-bg); border-radius: 5px; padding: 6px 8px; margin: 6px 0; width: 100%; }
.archive h2 { font-size: 16px; }
`;
