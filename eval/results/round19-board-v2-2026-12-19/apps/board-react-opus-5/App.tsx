import { useState } from "react";
import Board from "./Board";
import ArchivePage from "./ArchivePage";

type Tab = "board" | "archive";

export default function App() {
  const [tab, setTab] = useState<Tab>("board");
  return (
    <div className="app">
      <nav className="tabs">
        <button type="button" data-testid="tab-board" aria-pressed={tab === "board"} onClick={() => setTab("board")}>
          Board
        </button>
        <button type="button" data-testid="tab-archive" aria-pressed={tab === "archive"} onClick={() => setTab("archive")}>
          Archive
        </button>
      </nav>
      {tab === "board" ? <Board /> : <ArchivePage />}
    </div>
  );
}
