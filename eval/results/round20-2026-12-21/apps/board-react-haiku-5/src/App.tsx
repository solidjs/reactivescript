import { useState, type CSSProperties } from "react";
import ArchivePage from "./ArchivePage";
import BoardPage from "./BoardPage";

type Tab = "board" | "archive";

export default function App() {
  const [tab, setTab] = useState<Tab>("board");
  return (
    <main style={appStyle}>
      <nav style={tabsStyle}>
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

const appStyle: CSSProperties = { display: "grid", gap: 16, padding: 16, fontFamily: "system-ui, sans-serif" };
const tabsStyle: CSSProperties = { display: "flex", gap: 8 };
