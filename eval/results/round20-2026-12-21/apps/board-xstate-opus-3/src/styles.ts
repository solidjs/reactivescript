/** The app's styles, rendered with the app. */
export const styles = `
:root { font-family: system-ui, sans-serif; color: #1d2433; background: #f5f6f8; }
body { margin: 0; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tab { padding: 6px 14px; border: 1px solid #c8ccd4; background: #fff; border-radius: 6px; cursor: pointer; }
.tab.active { background: #1d2433; color: #fff; }
.board { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.columns { display: flex; gap: 12px; flex: 3; min-width: 0; flex-wrap: wrap; }
.column { flex: 1; min-width: 200px; background: #fff; border-radius: 8px; padding: 12px; }
.column h2, .detail h2, .archive-page h2 { font-size: 1rem; margin: 0 0 8px; }
.list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.row.selected .card { outline: 2px solid #3b6fd8; }
.card { flex: 1 1 100%; padding: 6px 8px; background: #eef1f6; border-radius: 6px; cursor: pointer; }
.card.pending { opacity: 0.6; cursor: default; }
.detail { flex: 1; min-width: 240px; background: #fff; border-radius: 8px; padding: 12px; }
.add { display: flex; gap: 6px; margin: 8px 0; flex-wrap: wrap; }
.add input { flex: 1; min-width: 0; }
.error { color: #b42318; }
.hint { color: #6b7280; font-size: 0.85rem; margin: 0 0 6px; }
button:disabled { opacity: 0.5; cursor: not-allowed; }
`;
