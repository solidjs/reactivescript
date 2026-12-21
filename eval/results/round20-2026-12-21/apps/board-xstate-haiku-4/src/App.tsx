import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import BoardPage from "./BoardPage";
import ArchivePage from "./ArchivePage";

export default function App() {
  const [snap, send] = useMachine(appMachine);
  const onArchive = snap.matches("archive");

  return (
    <main style={{ padding: 16, maxWidth: 1100, margin: "0 auto", fontFamily: "system-ui, sans-serif" }}>
      <h1>Sprint board</h1>
      <nav style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button type="button" data-testid="tab-board" aria-pressed={!onArchive} onClick={() => send({ type: "showBoard" })}>
          Board
        </button>
        <button type="button" data-testid="tab-archive" aria-pressed={onArchive} onClick={() => send({ type: "showArchive" })}>
          Archive
        </button>
      </nav>
      {onArchive ? <ArchivePage /> : <BoardPage />}
    </main>
  );
}
