export const styles = `
.app { font: 14px/1.4 system-ui, sans-serif; color: #1d2430; max-width: 1200px; margin: 0 auto; padding: 16px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid #d5dae1; margin-bottom: 16px; }
.tabs button { border: 0; background: none; padding: 8px 14px; cursor: pointer; border-bottom: 2px solid transparent; font: inherit; }
.tabs button[aria-selected="true"] { border-bottom-color: #2f6fde; font-weight: 600; }
.board { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.columns { display: flex; gap: 12px; flex: 3 1 600px; min-width: 0; }
.column { flex: 1 1 0; min-width: 0; background: #f3f5f8; border-radius: 8px; padding: 8px; }
.column h2, .detail h2 { font-size: 15px; margin: 4px 0 8px; }
.cards { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.card { background: #fff; border: 1px solid #d5dae1; border-radius: 6px; padding: 6px; display: flex; flex-direction: column; gap: 4px; }
.card.selected { border-color: #2f6fde; box-shadow: 0 0 0 1px #2f6fde; }
.card.pending { opacity: .6; }
.card-title { text-align: left; border: 0; background: none; padding: 0; font: inherit; cursor: pointer; overflow-wrap: anywhere; }
.moves { display: flex; gap: 4px; }
.moves button { font-size: 12px; padding: 1px 6px; }
.add-card, .add-item, .rename { display: flex; gap: 4px; margin-top: 8px; }
.add-card input, .add-item input, .rename input { flex: 1; min-width: 0; }
.detail { flex: 1 1 260px; border: 1px solid #d5dae1; border-radius: 8px; padding: 12px; }
.checklist ul, .archived ul { list-style: none; padding: 0; }
.checklist li, .archived li { display: flex; gap: 8px; align-items: center; margin: 4px 0; }
[role="alert"] { color: #b42318; }
@media (max-width: 700px) { .columns { flex-direction: column; } }
`
