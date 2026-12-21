import { useMachine } from "@xstate/react";
import BoardPage from "./board/BoardPage";
import ArchivePage from "./archive/ArchivePage";
import { tabsMachine } from "./tabs";

export default function App() {
  const [snap, send] = useMachine(tabsMachine);
  const onBoard = snap.matches("board");
  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: 16, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: "1.5rem" }}>Sprint board</h1>
      <nav role="tablist" style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button role="tab" data-testid="tab-board" aria-selected={onBoard} onClick={() => send({ type: "showBoard" })}>
          Board
        </button>
        <button role="tab" data-testid="tab-archive" aria-selected={!onBoard} onClick={() => send({ type: "showArchive" })}>
          Archive
        </button>
      </nav>
      {onBoard ? <BoardPage /> : <ArchivePage />}
    </main>
  );
}
