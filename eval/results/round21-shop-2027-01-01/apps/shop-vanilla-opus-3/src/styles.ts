export const CSS = `
body { margin: 0 auto; max-width: 44rem; padding: 1rem; font: 1rem/1.5 system-ui, sans-serif; color: #222; }
header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; margin-bottom: 1rem; }
button, input { font: inherit; padding: .25rem .75rem; margin-right: .25rem; }
button[aria-pressed="true"] { font-weight: 600; outline: 2px solid #2a6; }
ul { list-style: none; padding: 0; }
li { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem; padding: .25rem 0; }
li > span { flex: 1 1 14rem; }
.totals p { margin: 0; }
.promo, .promo-entry, .order { margin: 1rem 0; }
.error { color: #b00020; }
`;
