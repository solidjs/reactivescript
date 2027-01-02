export const css = `
.app { font: 15px/1.45 system-ui, sans-serif; color: #1c2430; max-width: 1200px; margin: 0 auto; padding: 16px; }
.app button, .app input { font: inherit; color: inherit; }
.app button { padding: 5px 11px; border: 1px solid #c6ccd6; border-radius: 6px; background: #fff; cursor: pointer; }
.app button:hover:enabled { background: #f0f3f8; }
.app button:disabled { color: #7d8693; background: #f6f7f9; cursor: default; }
.app button[aria-current] { background: #1f4fa8; border-color: #1f4fa8; color: #fff; }
.app :focus-visible { outline: 2px solid #2f6fe0; outline-offset: 1px; }
.app header, .app .bar, .app nav, .app .note, .app .results, .app .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.app header input { flex: 1 1 200px; padding: 6px 10px; border: 1px solid #8d96a5; border-radius: 6px; }
.app header .note { min-width: 90px; }
.app .bar { margin: 12px 0; min-height: 36px; }
.app .error { color: #a8201a; }
.app main { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; }
.app .results { min-height: 24px; color: #56606f; }
.app ul { list-style: none; margin: 0; padding: 0; }
.app li { display: flex; align-items: center; gap: 8px; border-bottom: 1px solid #e3e7ed; }
.app .row { flex: 1; min-width: 0; border: 0; border-radius: 0; padding: 9px 4px; text-align: left; overflow-wrap: anywhere; }
.app .row.unread { font-weight: 650; }
.app h2 { margin: 0; font-size: 20px; overflow-wrap: anywhere; }
.app .message { padding: 10px 0; border-top: 1px solid #e3e7ed; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 700px) { .app main { grid-template-columns: minmax(0, 1fr); } }
`;
