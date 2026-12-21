export const styles = `
.app { font: 14px/1.4 system-ui, sans-serif; margin: 0 auto; max-width: 1100px; padding: 12px 16px; color: #1d232b; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid #d0d6de; margin-bottom: 12px; }
.tabs button { border: 1px solid transparent; border-bottom: none; background: none; padding: 6px 14px; cursor: pointer; border-radius: 6px 6px 0 0; }
.tabs button[aria-selected="true"] { border-color: #d0d6de; background: #fff; font-weight: 600; }
.board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(240px, 1.2fr); gap: 12px; align-items: start; }
@media (max-width: 800px) { .board { grid-template-columns: 1fr; } }
.column, .detail { background: #f4f6f8; border-radius: 8px; padding: 10px; }
.column h2, .detail h2 { font-size: 15px; margin: 0 0 8px; }
.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.row { display: flex; align-items: center; gap: 4px; background: #fff; border: 1px solid #dde2e8; border-radius: 6px; padding: 4px 6px; }
.row.selected { border-color: #3b6fd8; box-shadow: 0 0 0 1px #3b6fd8; }
.card { flex: 1; text-align: left; border: none; background: none; padding: 2px; cursor: pointer; font: inherit; }
.card.pending { color: #6b7480; cursor: default; }
.moves button { padding: 0 6px; }
.error { color: #b42318; }
.form { display: flex; gap: 4px; margin-top: 8px; }
.form input { flex: 1; min-width: 0; }
`;
