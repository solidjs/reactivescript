import { useState } from "react";
import ArchivePage from "./ArchivePage";
import BoardPage from "./BoardPage";

type Tab = "board" | "archive";

export default function App() {
  const [tab, setTab] = useState<Tab>("board");

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", margin: "0 auto", maxWidth: 1200, padding: 16 }}>
      <header style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <h1 style={{ margin: "8px 0", fontSize: 24 }}>Sprint board</h1>
        <nav style={{ display: "flex", gap: 8 }}>
          <button type="button" data-testid="tab-board" aria-pressed={tab === "board"} onClick={() => setTab("board")}>
            Board
          </button>
          <button type="button" data-testid="tab-archive" aria-pressed={tab === "archive"} onClick={() => setTab("archive")}>
            Archive
          </button>
        </nav>
      </header>
      {tab === "board" ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}
