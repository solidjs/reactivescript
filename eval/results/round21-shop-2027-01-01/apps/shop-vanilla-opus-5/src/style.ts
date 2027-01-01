export const css = `
body { margin: 0; font: 16px/1.5 system-ui, sans-serif; color: #1d2a22; background: #f7f8f5; }
header, main, [data-testid="change-error"] { max-width: 44rem; margin: 0 auto; padding: .75rem 1rem; }
header, .row, li { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
header { justify-content: space-between; }
ul { list-style: none; margin: .75rem 0; padding: 0; }
li { padding: .4rem 0; border-bottom: 1px solid #dfe4dc; }
li > span { flex: 1; min-width: 12rem; }
h2 { margin: 1rem 0 0; font-size: 1.1rem; }
p { margin: .4rem 0; }
button, input { font: inherit; padding: .35rem .8rem; border: 1px solid #a9b5ab; border-radius: 6px; background: #fff; color: inherit; }
button { cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
button[aria-current], button[aria-pressed="true"] { background: #21603d; border-color: #21603d; color: #fff; }
[data-testid="order"] { flex: 1; text-align: left; }
.totals { margin: 1rem 0; }
[data-testid="total"] { font-weight: 600; }
.error { color: #a4261d; }
`;
