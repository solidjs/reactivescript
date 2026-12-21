import { useState } from "react";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";

type Tab = "board" | "archive";

export default function App() {
  const [tab, setTab] = useState<Tab>("board");

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", margin: "0 auto", maxWidth: "1100px", padding: "16px" }}>
      <h1 style={{ fontSize: "1.5rem" }}>Sprint board</h1>
      <nav style={{ display: "flex", gap: "8px", marginBottom: "16px" }}>
        <button
          type="button"
          data-testid="tab-board"
          aria-pressed={tab === "board"}
          onClick={() => setTab("board")}
        >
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
