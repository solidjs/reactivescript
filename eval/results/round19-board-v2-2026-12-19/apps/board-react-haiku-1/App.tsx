import { useState } from "react";
import { ArchivePage } from "./ArchivePage";
import { BoardPage } from "./BoardPage";

type Tab = "board" | "archive";

const css = `
  body { margin: 0; font-family: system-ui, sans-serif; background: #f6f7f9; color: #1d2330; }
  main { max-width: 1100px; margin: 0 auto; padding: 16px; box-sizing: border-box; }
  nav { display: flex; gap: 8px; margin-bottom: 16px; }
  nav button[aria-pressed="true"] { font-weight: 700; background: #1d2330; color: #fff; }
  .columns, .board { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
  .column { flex: 1 1 260px; min-width: 0; background: #fff; border-radius: 8px; padding: 12px; }
  .detail { flex: 1 1 260px; background: #fff; border-radius: 8px; padding: 12px; min-width: 0; }
  .cards, .items, .archived { list-style: none; padding: 0; margin: 0; }
  .card-row, .item-row, .archived-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 8px; }
  .card { flex: 1 1 auto; text-align: left; padding: 8px; border: 1px solid #d5dae3; border-radius: 6px; background: #fff; }
  .card[aria-pressed="true"] { border-color: #2f6fed; box-shadow: 0 0 0 1px #2f6fed; }
  .moves { display: flex; gap: 4px; }
  .inline-form { display: flex; gap: 6px; margin: 8px 0; }
  .inline-form input { flex: 1 1 auto; min-width: 0; padding: 6px; }
  [role="alert"] { color: #a4161a; }
  @media (max-width: 480px) { main { padding: 12px; } }
`;

export default function App() {
  const [tab, setTab] = useState<Tab>("board");
  return (
    <main>
      <style>{css}</style>
      <nav aria-label="Pages">
        <button
          type="button"
          data-testid="tab-board"
          aria-pressed={tab === "board"}
          onClick={() => setTab("board")}
        >
          Board
        </button>
        <button
          type="button"
          data-testid="tab-archive"
          aria-pressed={tab === "archive"}
          onClick={() => setTab("archive")}
        >
          Archive
        </button>
      </nav>
      {tab === "board" ? <BoardPage /> : <ArchivePage />}
    </main>
  );
}
