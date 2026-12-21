import { useState } from "react";
import Board from "./Board";
import ArchivePage from "./ArchivePage";

type Tab = "board" | "archive";

export default function App() {
  const [tab, setTab] = useState<Tab>("board");
  return (
    <div className="app">
      <style>{CSS}</style>
      <nav className="tabs">
        <button type="button" data-testid="tab-board" aria-pressed={tab === "board"} onClick={() => setTab("board")}>
          Board
        </button>
        <button type="button" data-testid="tab-archive" aria-pressed={tab === "archive"} onClick={() => setTab("archive")}>
          Archive
        </button>
      </nav>
      {tab === "board" ? <Board key="board" /> : <ArchivePage key="archive" />}
    </div>
  );
}

const CSS = `
.app { font-family: system-ui, sans-serif; margin: 0 auto; max-width: 1200px; padding: 16px; }
.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
.tabs button[aria-pressed="true"] { font-weight: 600; }
.board { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.columns { display: flex; gap: 12px; flex: 3 1 600px; }
.column { flex: 1 1 0; min-width: 0; background: #f4f5f7; border-radius: 6px; padding: 8px; }
.column h2, .detail h2, .archive-page h2 { font-size: 1rem; margin: 4px 0 8px; }
.cards, .checklist ul, .archive-page ul { list-style: none; margin: 0; padding: 0; }
.card-row { background: #fff; border-radius: 4px; margin-bottom: 6px; padding: 6px; }
.card { display: block; width: 100%; text-align: left; background: none; border: 0; padding: 2px; cursor: pointer; font: inherit; }
.card[aria-pressed="true"] { outline: 2px solid #4c6ef5; }
.card.adding { color: #777; cursor: default; }
.moves { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
.detail { flex: 1 1 260px; border: 1px solid #ddd; border-radius: 6px; padding: 12px; }
.error { color: #b00020; }
.new-card { margin-top: 8px; }
`;
