import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";

export default function App() {
  const [snap, send] = useMachine(appMachine);
  const onBoard = snap.matches("board");
  return (
    <div style={{ margin: "0 auto", maxWidth: 1100, padding: 16, fontFamily: "system-ui, sans-serif" }}>
      <nav style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button type="button" data-testid="tab-board" aria-pressed={onBoard} onClick={() => send({ type: "tab.board" })}>
          Board
        </button>
        <button
          type="button"
          data-testid="tab-archive"
          aria-pressed={!onBoard}
          onClick={() => send({ type: "tab.archive" })}
        >
          Archive
        </button>
      </nav>
      {onBoard ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}
