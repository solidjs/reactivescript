export const STYLES = `
.app { font-family: system-ui, sans-serif; margin: 0 auto; max-width: 1100px; padding: 16px; color: #1d1d1f; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs button[aria-selected="true"] { font-weight: 600; border-bottom: 2px solid #3366cc; }
.board-page { display: grid; grid-template-columns: 1fr 320px; gap: 16px; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.column { background: #f3f4f6; border-radius: 8px; padding: 8px; min-height: 120px; }
.column h3 { margin: 4px 0 8px; font-size: 15px; }
.cards { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.card-row { background: #fff; border-radius: 6px; padding: 6px; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
.card-row.selected { outline: 2px solid #3366cc; }
.card-row.pending { opacity: .6; }
.card { cursor: pointer; display: block; margin-bottom: 4px; }
.moves { display: flex; gap: 4px; }
.moves button { font-size: 11px; }
.detail { background: #f9fafb; border-radius: 8px; padding: 12px; }
.error { color: #b42318; }
.row { display: flex; gap: 8px; align-items: center; }
ul.items, ul.archived-list { list-style: none; padding: 0; }
@media (max-width: 760px) { .board-page, .columns { grid-template-columns: 1fr; } }
`;
