export const css = `
:root { font-family: system-ui, sans-serif; color: #1d2330; background: #fff; }
body { margin: 0; }
.app { max-width: 1100px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid #ccd; margin-bottom: 16px; }
.tabs button { border: 0; background: none; padding: 8px 14px; cursor: pointer; border-bottom: 2px solid transparent; }
.tabs button[aria-selected="true"] { border-bottom-color: #3456d6; font-weight: 600; }
.toolbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 12px; }
button[aria-pressed="true"] { background: #e3e9ff; }
.columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 16px; }
@media (max-width: 700px) { .columns { grid-template-columns: 1fr; } }
.list ul, .comments ul, .labels ul, .related ul, .results ul { list-style: none; padding: 0; margin: 0; }
.list li { padding: 6px 4px; border-bottom: 1px solid #eef; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.list li.selected { background: #f2f5ff; }
[data-testid="issue"] { cursor: pointer; flex: 1; }
.detail, .item { border: 1px solid #dde; border-radius: 6px; padding: 12px; }
.issue-detail > * { margin-bottom: 12px; }
.labels li { display: inline-flex; gap: 4px; margin-right: 8px; }
.label { background: #eef1f8; border-radius: 10px; padding: 1px 8px; }
.sending { color: #778; }
.error { color: #b3261e; }
`;
