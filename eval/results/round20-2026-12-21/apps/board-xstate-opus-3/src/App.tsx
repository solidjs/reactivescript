import { useMachine } from "@xstate/react";
import { appMachine } from "./appMachine";
import { BoardPage } from "./BoardPage";
import { ArchivePage } from "./ArchivePage";
import { styles } from "./styles";

export default function App() {
  const [state, send] = useMachine(appMachine);
  const onBoard = state.matches("board");
  return (
    <div className="app">
      <style>{styles}</style>
      <nav className="tabs" role="tablist">
        <button data-testid="tab-board" role="tab" aria-selected={onBoard} className={onBoard ? "tab active" : "tab"} onClick={() => send({ type: "open.board" })}>
          Board
        </button>
        <button data-testid="tab-archive" role="tab" aria-selected={!onBoard} className={!onBoard ? "tab active" : "tab"} onClick={() => send({ type: "open.archive" })}>
          Archive
        </button>
      </nav>
      <main>{onBoard ? <BoardPage /> : <ArchivePage />}</main>
    </div>
  );
}
