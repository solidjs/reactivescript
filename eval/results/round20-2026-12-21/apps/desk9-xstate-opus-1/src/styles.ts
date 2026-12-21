export const styles = `
:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
body { margin: 0; }
.desk { max-width: 72rem; margin: 0 auto; padding: 1rem; }
.tabs { display: flex; gap: .25rem; border-bottom: 1px solid #8884; margin-bottom: 1rem; }
.tabs button { border: 0; background: none; padding: .5rem 1rem; cursor: pointer; font: inherit; }
.tabs button[aria-selected="true"] { border-bottom: 2px solid currentColor; font-weight: 600; }
.issues, .help { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 1rem; }
@media (max-width: 700px) { .issues, .help { grid-template-columns: 1fr; } }
.pane { min-width: 0; }
.toolbar, .actions, .inline { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin: .5rem 0; }
button[aria-pressed="true"] { font-weight: 600; }
ul { list-style: none; padding: 0; margin: .25rem 0; }
.row { display: flex; gap: .5rem; align-items: center; padding: .15rem 0; }
.row-main { flex: 1; text-align: left; background: none; border: 0; padding: .25rem; cursor: pointer; font: inherit; }
.row.selected .row-main { background: #8882; }
.labels li { display: inline-flex; gap: .25rem; margin-right: .75rem; align-items: center; }
.label { padding: 0 .4rem; border-radius: .5rem; background: #8883; }
.sending { opacity: .6; }
[role="alert"] { color: #c33; }
.block { margin-top: 1rem; }
.hit { padding: .2rem; cursor: pointer; }
.hit.selected { font-weight: 600; }
`;
