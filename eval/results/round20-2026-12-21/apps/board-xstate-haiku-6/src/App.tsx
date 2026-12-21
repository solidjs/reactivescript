import { useActorRef, useSelector } from "@xstate/react";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";
import { appMachine } from "./appMachine";

export default function App() {
  const app = useActorRef(appMachine);
  const page = useSelector(app, (s) => s.value);

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: "0 16px", maxWidth: 1100, margin: "0 auto" }}>
      <nav style={{ display: "flex", gap: 8, padding: "12px 0" }}>
        <button data-testid="tab-board" aria-current={page === "board"} onClick={() => app.send({ type: "showBoard" })}>
          Board
        </button>
        <button data-testid="tab-archive" aria-current={page === "archive"} onClick={() => app.send({ type: "showArchive" })}>
          Archive
        </button>
      </nav>
      {page === "board" ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}
