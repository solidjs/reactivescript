import { useMachine } from "@xstate/react";
import BoardPage from "./board/BoardPage.js";
import ArchivePage from "./archive/ArchivePage.js";
import { tabsMachine } from "./tabs.js";

export default function App() {
  const [tabs, send] = useMachine(tabsMachine);
  const onArchive = tabs.value === "archive";

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 16, maxWidth: 1100, margin: "0 auto" }}>
      <nav style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button type="button" data-testid="tab-board" aria-pressed={!onArchive} onClick={() => send({ type: "SHOW_BOARD" })}>
          Board
        </button>
        <button type="button" data-testid="tab-archive" aria-pressed={onArchive} onClick={() => send({ type: "SHOW_ARCHIVE" })}>
          Archive
        </button>
      </nav>
      {onArchive ? <ArchivePage /> : <BoardPage />}
    </div>
  );
}
