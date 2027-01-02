export const css = `
.app { font: 15px/1.4 system-ui, sans-serif; max-width: 1100px; margin: 0 auto; padding: 12px; }
.app header, .app nav, .app .bar, .app .notice { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.app .notice { min-height: 30px; }
.app main { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); gap: 24px; }
.app section { min-width: 0; }
.app ul { list-style: none; margin: 0; padding: 0; }
.app li { display: flex; align-items: center; gap: 8px; border-bottom: 1px solid #ddd; }
.app li.current { background: #e8f0fe; }
.app .row { flex: 1; min-width: 0; padding: 8px 4px; border: 0; background: none; color: inherit; font: inherit; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.app .unread, .app [aria-current] { font-weight: 600; }
.app .message { white-space: pre-wrap; overflow-wrap: anywhere; }
.app .error { color: #b3261e; }
`;
