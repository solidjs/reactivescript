import { useMachine } from "@xstate/react";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";
import { appMachine } from "./machines/app";
import "./styles.css";

export default function App() {
  const [snapshot, send] = useMachine(appMachine);
  const board = snapshot.children.board;
  const archive = snapshot.children.archive;
  const onBoard = snapshot.matches("board");
  return (
    <div className="app">
      <nav className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={onBoard} data-testid="tab-board" onClick={() => send({ type: "open.board" })}>
          Board
        </button>
        <button type="button" role="tab" aria-selected={!onBoard} data-testid="tab-archive" onClick={() => send({ type: "open.archive" })}>
          Archive
        </button>
      </nav>
      <main>
        {onBoard && board && <BoardPage key={board.sessionId} actor={board} />}
        {!onBoard && archive && <ArchivePage key={archive.sessionId} actor={archive} />}
      </main>
    </div>
  );
}
