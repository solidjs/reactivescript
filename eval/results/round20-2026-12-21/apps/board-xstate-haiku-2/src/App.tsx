import { useMachine } from "@xstate/react";
import { createMachine } from "xstate";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";

/** which page is open; leaving a page unmounts it, which discards it */
const pagesMachine = createMachine({
  id: "pages",
  initial: "board",
  states: {
    board: { on: { openArchive: "archive" } },
    archive: { on: { openBoard: "board" } },
  },
});

export default function App() {
  const [pages, send] = useMachine(pagesMachine);
  const onBoard = pages.matches("board");

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 16 }}>
      <nav style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          data-testid="tab-board"
          aria-current={onBoard ? "page" : undefined}
          onClick={() => send({ type: "openBoard" })}
        >
          Board
        </button>
        <button
          type="button"
          data-testid="tab-archive"
          aria-current={onBoard ? undefined : "page"}
          onClick={() => send({ type: "openArchive" })}
        >
          Archive
        </button>
      </nav>
      {onBoard ? <BoardPage /> : <ArchivePage />}
    </main>
  );
}
