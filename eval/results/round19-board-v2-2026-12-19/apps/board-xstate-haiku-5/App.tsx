import { useMachine } from "@xstate/react";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";
import { tabsMachine } from "./machines/tabs";

export default function App() {
  const [tabs, sendTab] = useMachine(tabsMachine);
  const onArchive = tabs.matches("archive");
  return (
    <div>
      <nav style={{ display: "flex", gap: 8, padding: 16, fontFamily: "system-ui, sans-serif" }}>
        <button
          data-testid="tab-board"
          aria-pressed={!onArchive}
          onClick={() => sendTab({ type: "SHOW_BOARD" })}
        >
          Board
        </button>
        <button
          data-testid="tab-archive"
          aria-pressed={onArchive}
          onClick={() => sendTab({ type: "SHOW_ARCHIVE" })}
        >
          Archive
        </button>
      </nav>
      {onArchive ? <ArchivePage /> : <BoardPage />}
    </div>
  );
}
