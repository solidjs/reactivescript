export const STYLE = `
:root {
  --bg: #f6f7f9; --surface: #ffffff; --border: #d9dde3; --text: #1c2026; --muted: #66707d;
  --accent: #2f6fdf; --accent-text: #ffffff; --danger: #c23a3a; --selected: #e6efff; --pending: #8a93a0;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #14171c; --surface: #1d2128; --border: #343a44; --text: #e6e9ee; --muted: #9aa4b2;
    --accent: #6d9cf0; --accent-text: #0d1117; --danger: #f07a7a; --selected: #233452; --pending: #7d8693;
    color-scheme: dark;
  }
}
:root[data-theme="dark"] {
  --bg: #14171c; --surface: #1d2128; --border: #343a44; --text: #e6e9ee; --muted: #9aa4b2;
  --accent: #6d9cf0; --accent-text: #0d1117; --danger: #f07a7a; --selected: #233452; --pending: #7d8693;
  color-scheme: dark;
}
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; box-sizing: border-box; }
.top { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; justify-content: space-between; margin-bottom: 16px; }
.top h1 { font-size: 20px; margin: 0; }
.tabs { display: flex; gap: 4px; }
.tab { border: 1px solid var(--border); background: var(--surface); color: var(--text); padding: 6px 14px; border-radius: 6px; cursor: pointer; font: inherit; }
.tab[aria-selected="true"] { background: var(--accent); color: var(--accent-text); border-color: var(--accent); }
.board-layout { display: grid; grid-template-columns: minmax(0, 3fr) minmax(260px, 1fr); gap: 16px; align-items: start; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 900px) { .board-layout { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 640px) { .columns { grid-template-columns: minmax(0, 1fr); } }
.column, .detail, .archived { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 12px; min-width: 0; }
.col-head { font-size: 15px; margin: 0 0 8px; }
.cards, .items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.card-row { display: flex; flex-direction: column; gap: 4px; border: 1px solid var(--border); border-radius: 6px; padding: 8px; background: var(--bg); }
.card-row.selected { background: var(--selected); border-color: var(--accent); }
.card-row.pending, .item-row.pending { color: var(--pending); font-style: italic; }
.card { cursor: pointer; overflow-wrap: anywhere; }
.card.static, .card-row.pending .card { cursor: default; }
.card:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.moves { display: flex; flex-wrap: wrap; gap: 4px; }
.btn { border: 1px solid var(--border); background: var(--surface); color: var(--text); border-radius: 6px; padding: 5px 10px; cursor: pointer; font: inherit; }
.btn.small { padding: 2px 8px; font-size: 12px; }
.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
.btn.danger { color: var(--danger); border-color: var(--danger); }
.btn:disabled { opacity: .45; cursor: not-allowed; }
.input { flex: 1; min-width: 0; border: 1px solid var(--border); background: var(--bg); color: var(--text); border-radius: 6px; padding: 5px 8px; font: inherit; }
.add-row { display: flex; gap: 6px; margin-top: 10px; }
.error { color: var(--danger); margin: 6px 0; overflow-wrap: anywhere; }
.muted { color: var(--muted); margin: 4px 0; }
.notices:empty { display: none; }
.notices { margin-bottom: 8px; }
.detail-title { font-size: 16px; margin: 0; overflow-wrap: anywhere; }
.sub { font-size: 13px; margin: 16px 0 6px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
.actions { margin-top: 8px; }
.item-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.item { overflow-wrap: anywhere; }
.progress { margin: 8px 0 0; color: var(--muted); }
.page-title { font-size: 16px; margin: 0 0 8px; }
`;
