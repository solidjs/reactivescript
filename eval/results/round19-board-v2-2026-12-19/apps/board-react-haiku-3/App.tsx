import { useState } from "react";
import ArchivePage from "./ArchivePage.js";
import BoardPage from "./BoardPage.js";

type Tab = "board" | "archive";

export default function App() {
  const [tab, setTab] = useState<Tab>("board");

  return (
    <main style={{ padding: 16, maxWidth: 1100, margin: "0 auto", fontFamily: "system-ui, sans-serif" }}>
      <nav style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button type="button" data-testid="tab-board" aria-pressed={tab === "board"} onClick={() => setTab("board")}>
          Board
        </button>
        <button
          type="button"
          data-testid="tab-archive"
          aria-pressed={tab === "archive"}
          onClick={() => setTab("archive")}
        >
          Archive
        </button>
      </nav>
      {tab === "board" ? <BoardPage /> : <ArchivePage />}
    </main>
  );
}
