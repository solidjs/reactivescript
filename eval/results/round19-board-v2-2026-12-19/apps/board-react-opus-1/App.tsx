import { useState } from "react";
import BoardPage from "./BoardPage";
import ArchivePage from "./ArchivePage";

type Page = "board" | "archive";

const CSS = `
:root { color-scheme: light dark; font-family: system-ui, sans-serif; }
body { margin: 0; }
.app { padding: 16px; max-width: 1100px; margin: 0 auto; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs button[aria-pressed="true"] { font-weight: 700; }
.board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.column { border: 1px solid #8884; border-radius: 8px; padding: 8px; min-width: 0; }
.column h2 { font-size: 1rem; margin: 0 0 8px; }
.row { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; padding: 4px 0; }
.card { flex: 1 1 auto; cursor: pointer; padding: 4px 6px; border-radius: 4px; background: #8881; overflow-wrap: anywhere; }
.card.selected { outline: 2px solid #4a7cff; }
.card.pending { opacity: 0.6; cursor: default; }
.error { color: #c33; }
.adder { display: flex; gap: 4px; margin-top: 8px; }
.adder input { flex: 1; min-width: 0; }
.detail { margin-top: 16px; border: 1px solid #8884; border-radius: 8px; padding: 12px; }
@media (max-width: 700px) { .board { grid-template-columns: 1fr; } }
`;

export default function App() {
  const [page, setPage] = useState<Page>("board");
  return (
    <div className="app">
      <style>{CSS}</style>
      <nav className="tabs">
        <button type="button" data-testid="tab-board" aria-pressed={page === "board"} onClick={() => setPage("board")}>Board</button>
        <button type="button" data-testid="tab-archive" aria-pressed={page === "archive"} onClick={() => setPage("archive")}>Archive</button>
      </nav>
      {page === "board" ? <BoardPage key="board" /> : <ArchivePage key="archive" />}
    </div>
  );
}
