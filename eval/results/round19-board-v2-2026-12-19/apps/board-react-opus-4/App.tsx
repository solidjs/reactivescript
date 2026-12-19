import { useState } from "react";
import Board from "./Board";
import Archive from "./Archive";
import "./app.css";

type Tab = "board" | "archive";

export default function App() {
  const [tab, setTab] = useState<Tab>("board");
  return (
    <div className="app">
      <nav className="tabs" role="tablist">
        <button type="button" role="tab" data-testid="tab-board" aria-selected={tab === "board"} onClick={() => setTab("board")}>Board</button>
        <button type="button" role="tab" data-testid="tab-archive" aria-selected={tab === "archive"} onClick={() => setTab("archive")}>Archive</button>
      </nav>
      <main>{tab === "board" ? <Board /> : <Archive />}</main>
    </div>
  );
}
