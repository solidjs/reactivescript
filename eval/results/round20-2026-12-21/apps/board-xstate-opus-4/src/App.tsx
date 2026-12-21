import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import { BoardPage } from "./BoardPage";
import { ArchivePage } from "./ArchivePage";
import { STYLES } from "./styles";

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const onBoard = snapshot.matches("board");
  return (
    <div className="app">
      <style>{STYLES}</style>
      <nav className="tabs" role="tablist">
        <button data-testid="tab-board" role="tab" aria-selected={onBoard} onClick={() => send({ type: "open.board" })}>
          Board
        </button>
        <button data-testid="tab-archive" role="tab" aria-selected={!onBoard} onClick={() => send({ type: "open.archive" })}>
          Archive
        </button>
      </nav>
      {onBoard ? <BoardPage key="board" /> : <ArchivePage key="archive" />}
    </div>
  );
}
