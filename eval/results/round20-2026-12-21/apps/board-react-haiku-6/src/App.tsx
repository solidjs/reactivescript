import { useState, type CSSProperties } from "react";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";

type Page = "board" | "archive";

/** Leaving a page unmounts it, so opening it again starts it afresh. */
export default function App() {
  const [page, setPage] = useState<Page>("board");
  return (
    <main style={mainStyle}>
      <h1 style={{ fontSize: 22, margin: "8px 0 12px" }}>Sprint board</h1>
      <nav style={navStyle}>
        <button
          type="button"
          data-testid="tab-board"
          aria-current={page === "board" ? "page" : undefined}
          onClick={() => setPage("board")}
        >
          Board
        </button>
        <button
          type="button"
          data-testid="tab-archive"
          aria-current={page === "archive" ? "page" : undefined}
          onClick={() => setPage("archive")}
        >
          Archive
        </button>
      </nav>
      {page === "board" ? <BoardPage /> : <ArchivePage />}
    </main>
  );
}

const mainStyle: CSSProperties = { maxWidth: 1200, margin: "0 auto", padding: 16, fontFamily: "system-ui, sans-serif" };
const navStyle: CSSProperties = { display: "flex", gap: 8, marginBottom: 16 };
