export const css = `
:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
body { margin: 0; }
.app { padding: 16px; max-width: 1200px; margin: 0 auto; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs [aria-selected="true"] { font-weight: 700; text-decoration: underline; }
.board { display: grid; grid-template-columns: 3fr 1fr; gap: 16px; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.column { border: 1px solid #8884; border-radius: 8px; padding: 8px; min-width: 0; }
.column h2, .detail h2 { font-size: 1rem; margin: 0 0 8px; }
.cards, .items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.cards li, .items li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.card { flex: 1 1 100%; text-align: left; padding: 6px; border: 1px solid #8886; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
.card[aria-pressed="true"] { outline: 2px solid #3b82f6; }
.card.adding { opacity: .6; cursor: default; }
.error { color: #dc2626; }
.add { display: flex; gap: 4px; margin-top: 8px; }
.add input { flex: 1; min-width: 0; }
.detail { border: 1px solid #8884; border-radius: 8px; padding: 8px; }
@media (max-width: 800px) { .board, .columns { grid-template-columns: 1fr; } }
`;
