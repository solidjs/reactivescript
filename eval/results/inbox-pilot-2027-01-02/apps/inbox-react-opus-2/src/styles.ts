export const css = `
.mail { font: 15px/1.45 system-ui, sans-serif; max-width: 1100px; margin: 0 auto; padding: 16px; color: #1c2024; }
.mail button, .mail input { font: inherit; }
.mail button { padding: 4px 10px; border: 1px solid #c4c9cf; border-radius: 6px; background: #fff; color: inherit; cursor: pointer; }
.mail button:disabled { color: #8b9198; background: #f4f5f6; cursor: default; }
.mail header, .mail nav, .mail .bar, .mail .notices { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.mail nav button[aria-current] { background: #1f4fbf; border-color: #1f4fbf; color: #fff; }
.mail input[type=search] { flex: 1 1 200px; padding: 5px 10px; border: 1px solid #c4c9cf; border-radius: 6px; }
.mail .notices { flex-basis: 100%; gap: 16px; min-height: 36px; }
.mail main { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); gap: 24px; margin-top: 8px; }
.mail section { min-width: 0; }
.mail .bar { margin-bottom: 8px; }
.mail ul { list-style: none; margin: 0; padding: 0; }
.mail li { display: flex; align-items: center; gap: 8px; border-bottom: 1px solid #e6e8eb; }
.mail li button { flex: 1; min-width: 0; text-align: left; border: 0; padding: 9px 8px; overflow-wrap: anywhere; }
.mail li button:hover { background: #f4f5f6; }
.mail li button[aria-current] { background: #e8eefc; }
.mail li.unread button { font-weight: 600; }
.mail h2 { font-size: 20px; margin: 8px 0 0; overflow-wrap: anywhere; }
.mail .message { white-space: pre-wrap; overflow-wrap: anywhere; border-top: 1px solid #e6e8eb; margin: 0; padding: 12px 0; }
.mail .quiet { color: #5d656e; }
.mail .error { color: #b3261e; }
`;
