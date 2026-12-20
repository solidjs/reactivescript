export const css = `
:root { --bg:#f6f7f9; --panel:#fff; --text:#1d2330; --muted:#6b7280; --line:#e2e5ea; --accent:#2f6fde; --danger:#c2352b; --pending:#9aa3b2; color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { --bg:#14171c; --panel:#1d2128; --text:#e6e8ec; --muted:#9aa1ad; --line:#2c323b; --accent:#6b9cf0; --danger:#f0776d; --pending:#6c7482; } }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--text); font:14px/1.4 system-ui, sans-serif; }
.app { max-width:1200px; margin:0 auto; padding:16px; }
.tabs { display:flex; gap:8px; margin-bottom:16px; }
.tab { padding:6px 14px; border:1px solid var(--line); background:var(--panel); color:var(--text); border-radius:6px; cursor:pointer; }
.tab.on { border-color:var(--accent); color:var(--accent); font-weight:600; }
button { font:inherit; cursor:pointer; }
button:disabled { cursor:not-allowed; opacity:.45; }
.layout { display:grid; grid-template-columns: 1fr 300px; gap:16px; align-items:start; }
@media (max-width: 800px) { .layout { grid-template-columns: 1fr; } .columns { grid-template-columns: 1fr !important; } }
.columns { display:grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap:12px; }
.column, .detail, .archived { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:12px; }
.column h2, .detail h2 { font-size:15px; margin:0 0 8px; }
.cards, .items { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; }
.card-row { border:1px solid var(--line); border-radius:6px; padding:6px 8px; display:flex; flex-direction:column; gap:4px; }
.card-row.selected { border-color:var(--accent); }
.card-row.pending, .items .pending { color:var(--pending); font-style:italic; }
.card { cursor:pointer; overflow-wrap:anywhere; }
.moves { display:flex; gap:4px; flex-wrap:wrap; }
.moves button { font-size:12px; padding:1px 6px; }
.add, .row { display:flex; gap:6px; margin-top:10px; flex-wrap:wrap; }
input { flex:1; min-width:0; padding:4px 6px; font:inherit; background:var(--bg); color:var(--text); border:1px solid var(--line); border-radius:4px; }
.items li { display:flex; justify-content:space-between; gap:8px; align-items:center; }
.muted { color:var(--muted); }
.error { color:var(--danger); }
.danger { margin-top:10px; color:var(--danger); }
.archived .card-row { flex-direction:row; justify-content:space-between; align-items:center; }
.notices:empty { display:none; }
`;
