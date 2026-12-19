import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import { BoardPage } from "./board/BoardPage";
import { ArchivePage } from "./archive/ArchivePage";
import "./styles.css";

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const onBoard = snapshot.matches("board");
  return (
    <div className="app">
      <nav className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={onBoard} data-testid="tab-board" onClick={() => send({ type: "openBoard" })}>
          Board
        </button>
        <button type="button" role="tab" aria-selected={!onBoard} data-testid="tab-archive" onClick={() => send({ type: "openArchive" })}>
          Archive
        </button>
      </nav>
      <main>{onBoard ? <BoardPage /> : <ArchivePage />}</main>
    </div>
  );
}
