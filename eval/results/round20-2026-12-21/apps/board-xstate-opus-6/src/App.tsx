import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import { BoardPage } from "./BoardPage";
import { ArchivePage } from "./ArchivePage";
import { styles } from "./styles";

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const onBoard = snapshot.matches("board");
  return (
    <div className="app">
      <style>{styles}</style>
      <nav className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          data-testid="tab-board"
          aria-selected={onBoard}
          onClick={() => send({ type: "openBoard" })}
        >
          Board
        </button>
        <button
          type="button"
          role="tab"
          data-testid="tab-archive"
          aria-selected={!onBoard}
          onClick={() => send({ type: "openArchive" })}
        >
          Archive
        </button>
      </nav>
      {onBoard ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}
