import { useState } from "react";
import ArchivePage from "./ArchivePage";
import BoardPage from "./BoardPage";
import { S } from "./styles";

type Tab = "board" | "archive";

export default function App() {
  const [tab, setTab] = useState<Tab>("board");

  const tabButton = (t: Tab, label: string) => (
    <button
      type="button"
      data-testid={`tab-${t}`}
      aria-pressed={tab === t}
      style={{ ...S.tab, ...(tab === t ? S.tabActive : {}) }}
      onClick={() => setTab(t)}
    >
      {label}
    </button>
  );

  return (
    <div style={S.page}>
      <h1 style={{ fontSize: 22, margin: "0 0 12px" }}>Sprint board</h1>
      <nav style={S.tabs}>
        {tabButton("board", "Board")}
        {tabButton("archive", "Archive")}
      </nav>
      {tab === "board" ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}
