import { useActorRef, useSelector } from "@xstate/react";
import { appMachine } from "./app/appMachine";
import { ArchivePage } from "./ui/ArchivePage";
import { BoardPage } from "./ui/BoardPage";
import { styles } from "./ui/styles";

export default function App() {
  const app = useActorRef(appMachine);
  const page = useSelector(app, s => (s.matches("archive") ? "archive" : "board"));
  const board = useSelector(app, s => s.children.board);
  const archive = useSelector(app, s => s.children.archive);

  return (
    <div className="app">
      <style>{styles}</style>
      <nav className="tabs" role="tablist" aria-label="Pages">
        <button type="button" role="tab" aria-selected={page === "board"} data-testid="tab-board" onClick={() => app.send({ type: "tab.board" })}>
          Board
        </button>
        <button type="button" role="tab" aria-selected={page === "archive"} data-testid="tab-archive" onClick={() => app.send({ type: "tab.archive" })}>
          Archive
        </button>
      </nav>
      <main>
        {page === "board" && board && <BoardPage key={board.sessionId} actor={board} />}
        {page === "archive" && archive && <ArchivePage key={archive.sessionId} actor={archive} />}
      </main>
    </div>
  );
}
