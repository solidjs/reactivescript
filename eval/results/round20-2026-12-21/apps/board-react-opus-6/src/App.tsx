import { useState } from "react";
import { Board } from "./Board";
import { ArchivePage } from "./ArchivePage";
import { css } from "./styles";

type Page = "board" | "archive";

export default function App() {
  const [page, setPage] = useState<Page>("board");
  return (
    <div className="app">
      <style>{css}</style>
      <nav className="tabs" role="tablist">
        <button type="button" role="tab" data-testid="tab-board" aria-selected={page === "board"} onClick={() => setPage("board")}>
          Board
        </button>
        <button type="button" role="tab" data-testid="tab-archive" aria-selected={page === "archive"} onClick={() => setPage("archive")}>
          Archive
        </button>
      </nav>
      {/* only the open page is mounted: leaving a page discards it */}
      {page === "board" ? <Board /> : <ArchivePage />}
    </div>
  );
}
