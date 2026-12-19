import { useMachine } from "@xstate/react";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";
import { appMachine } from "./appMachine";

export default function App() {
  const [snap, send] = useMachine(appMachine);
  const onBoard = snap.matches("board");
  return (
    <div className="app">
      <nav className="tabs">
        <button
          data-testid="tab-board"
          aria-pressed={onBoard}
          onClick={() => send({ type: "SHOW_BOARD" })}
        >
          Board
        </button>
        <button
          data-testid="tab-archive"
          aria-pressed={!onBoard}
          onClick={() => send({ type: "SHOW_ARCHIVE" })}
        >
          Archive
        </button>
      </nav>
      {onBoard ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}
