/** The app's styles, mounted by App. */
export const styles = `
:root { font-family: system-ui, sans-serif; color: #1d1d1f; background: #f5f5f7; }
body { margin: 0; }
.app { max-width: 1100px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 4px; margin-bottom: 16px; }
.tab { padding: 6px 14px; border: 1px solid #ccc; background: #fff; border-radius: 6px; cursor: pointer; }
.tab.active { background: #1d1d1f; color: #fff; }
.layout { display: flex; gap: 16px; flex-wrap: wrap; }
.columns { display: flex; gap: 12px; flex: 3 1 600px; }
.column { flex: 1; background: #fff; border-radius: 8px; padding: 8px 12px; min-width: 0; }
.column h2 { font-size: 1rem; margin: 4px 0 8px; }
.cards, .items, .rows { list-style: none; padding: 0; margin: 0; }
.card-row { display: flex; align-items: center; gap: 4px; margin-bottom: 6px; }
.card { flex: 1; text-align: left; padding: 6px 8px; border: 1px solid #ddd; border-radius: 6px; background: #fafafa; cursor: pointer; font: inherit; }
.card-row.selected .card { border-color: #0a66d6; background: #eaf2fd; }
.card-row.adding .card { color: #888; cursor: default; }
.moves { display: flex; gap: 2px; }
.moves button { padding: 2px 6px; }
.detail { flex: 1 1 260px; background: #fff; border-radius: 8px; padding: 8px 12px; }
.detail h2 { font-size: 1.1rem; }
.inline-form, .new-card { display: flex; gap: 4px; flex-wrap: wrap; margin: 8px 0; }
.new-card input, .inline-form input { flex: 1; min-width: 0; }
.item-row, .row { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; }
.muted { color: #777; }
.error { color: #b00020; }
.danger { color: #b00020; }
button:disabled { opacity: 0.4; cursor: not-allowed; }
`;
