export const STYLES = `
:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
body { margin: 0; }
.app { max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tab { padding: 6px 14px; border: 1px solid #888; background: transparent; border-radius: 6px; cursor: pointer; }
.tab.current { background: #2563eb; color: white; border-color: #2563eb; }
.board { display: grid; grid-template-columns: 1fr 320px; gap: 16px; }
.columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.column { border: 1px solid #ccc; border-radius: 8px; padding: 8px; min-height: 200px; }
.column h2 { font-size: 1rem; margin: 0 0 8px; }
.cards, .items, .archived-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.card-row { display: flex; flex-direction: column; gap: 4px; border: 1px solid #ddd; border-radius: 6px; padding: 6px; }
.card-row.selected { border-color: #2563eb; box-shadow: 0 0 0 1px #2563eb; }
.card-row.adding { opacity: 0.6; }
.card { text-align: left; background: none; border: none; padding: 0; font: inherit; color: inherit; cursor: pointer; }
.moves { display: flex; gap: 4px; }
.move { min-width: 28px; }
.add-card, .add-item, .rename { display: flex; gap: 6px; margin-top: 8px; }
.add-card input, .add-item input, .rename input { flex: 1; min-width: 0; }
.detail { border: 1px solid #ccc; border-radius: 8px; padding: 12px; }
.detail h2 { font-size: 1.1rem; margin: 0; }
.item-row, .archived-row { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
.error { color: #dc2626; }
.status { color: #666; }
@media (max-width: 800px) {
  .board { grid-template-columns: 1fr; }
  .columns { grid-template-columns: 1fr; }
}
`
