import { useState } from "react";
import { BoardPage } from "./Board";
import { ArchivePage } from "./Archive";
import "./styles.css";

type Page = "board" | "archive";

export default function App() {
  const [page, setPage] = useState<Page>("board");
  return (
    <div className="app">
      <nav className="tabs" role="tablist">
        <button type="button" role="tab" data-testid="tab-board" aria-selected={page === "board"} onClick={() => setPage("board")}>
          Board
        </button>
        <button type="button" role="tab" data-testid="tab-archive" aria-selected={page === "archive"} onClick={() => setPage("archive")}>
          Archive
        </button>
      </nav>
      <main>{page === "board" ? <BoardPage key="board" /> : <ArchivePage key="archive" />}</main>
    </div>
  );
}
