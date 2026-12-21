import { useMachine } from "@xstate/react";
import { createMachine } from "xstate";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";

// which page is open; leaving a page stops its machine, so opening it again starts fresh
const tabsMachine = createMachine({
  id: "tabs",
  initial: "board",
  states: {
    board: { on: { showArchive: { target: "archive" } } },
    archive: { on: { showBoard: { target: "board" } } },
  },
});

export default function App() {
  const [tabs, send] = useMachine(tabsMachine);
  const onBoard = tabs.matches("board");
  return (
    <main>
      <nav>
        <button type="button" data-testid="tab-board" aria-pressed={onBoard} onClick={() => send({ type: "showBoard" })}>
          Board
        </button>
        <button
          type="button"
          data-testid="tab-archive"
          aria-pressed={!onBoard}
          onClick={() => send({ type: "showArchive" })}
        >
          Archive
        </button>
      </nav>
      {onBoard ? <BoardPage /> : <ArchivePage />}
    </main>
  );
}
