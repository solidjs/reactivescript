export const css = `
:root { font-family: system-ui, sans-serif; color: #1d2330; background: #f6f7f9; }
body { margin: 0; }
.desk { max-width: 1000px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid #ccd; margin-bottom: 16px; }
.tabs button { border: 1px solid #ccd; border-bottom: none; background: #e9ebf0; padding: 8px 14px; border-radius: 6px 6px 0 0; cursor: pointer; }
.tabs button[aria-selected="true"] { background: #fff; font-weight: 600; }
.toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
.issues { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 16px; }
@media (max-width: 700px) { .issues { grid-template-columns: 1fr; } }
.panel { background: #fff; border: 1px solid #dde; border-radius: 8px; padding: 12px; }
.rows { list-style: none; margin: 0; padding: 0; }
.rows li { display: flex; gap: 6px; align-items: center; padding: 4px 0; border-bottom: 1px solid #eef; }
.rows li:last-child { border-bottom: none; }
.issue-row { flex: 1; text-align: left; background: none; border: none; padding: 4px; cursor: pointer; font: inherit; }
.issue-row[aria-current="true"] { background: #eef3ff; border-radius: 4px; }
.error { color: #b00020; }
.muted { color: #667; }
.section { margin-top: 12px; padding-top: 8px; border-top: 1px solid #eef; }
.section h3 { margin: 0 0 6px; font-size: 0.95em; }
.inline-form { display: flex; gap: 6px; margin-top: 6px; }
.chip { display: inline-flex; gap: 4px; align-items: center; background: #eef; border-radius: 12px; padding: 2px 8px; margin: 2px; }
.hits button { background: none; border: none; font: inherit; cursor: pointer; padding: 2px 0; text-align: left; }
.form { display: grid; gap: 10px; max-width: 420px; }
button { font: inherit; }
input { font: inherit; padding: 4px 6px; }
`;
