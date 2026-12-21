import { useState } from "react";
import ArchivePage from "./ArchivePage";
import BoardPage from "./BoardPage";

type Tab = "board" | "archive";

const css = `
  :root { color-scheme: light dark; --bg: #f6f7f9; --fg: #1c1f24; --muted: #5b6370; --card: #ffffff; --line: #d7dce3; --accent: #2b6cb0; --danger: #b42318; }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) { --bg: #14161a; --fg: #e8eaed; --muted: #9aa3ae; --card: #1f232a; --line: #343a44; --accent: #6aa7e8; --danger: #f2a09a; }
  }
  :root[data-theme="dark"] { --bg: #14161a; --fg: #e8eaed; --muted: #9aa3ae; --card: #1f232a; --line: #343a44; --accent: #6aa7e8; --danger: #f2a09a; }
  body { margin: 0; background: var(--bg); color: var(--fg); font-family: system-ui, sans-serif; }
  .app { padding: 16px; max-width: 1100px; margin: 0 auto; }
  .tabs { display: flex; gap: 8px; margin-bottom: 16px; }
  .tabs button[aria-pressed="true"] { font-weight: 600; border-color: var(--accent); }
  button { font: inherit; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--fg); cursor: pointer; }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  input { font: inherit; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--fg); max-width: 100%; }
  [role="alert"] { color: var(--danger); }
  .board-body { display: flex; gap: 16px; flex-wrap: wrap; align-items: flex-start; }
  .columns { display: flex; gap: 12px; flex: 3 1 560px; flex-wrap: wrap; }
  .column { flex: 1 1 170px; min-width: 0; background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 10px; }
  .column h2 { font-size: 1rem; margin: 0 0 8px; }
  .cards, .archived-list { list-style: none; padding: 0; margin: 0; }
  .card-row { margin-bottom: 8px; }
  .card { display: block; width: 100%; text-align: left; }
  .card[aria-pressed="true"] { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .moves { display: flex; gap: 4px; margin-top: 4px; }
  .moves button { font-size: 0.8rem; padding: 2px 6px; }
  .add { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px; }
  .detail { flex: 2 1 280px; background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 12px; min-width: 0; }
  .detail form { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
  .detail ul { list-style: none; padding: 0; }
  .detail li { display: flex; gap: 8px; align-items: center; margin: 4px 0; }
  .archived-row { display: flex; gap: 8px; align-items: center; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid var(--line); }
`;

export default function App() {
  const [tab, setTab] = useState<Tab>("board");
  return (
    <div className="app">
      <style>{css}</style>
      <nav className="tabs">
        <button type="button" data-testid="tab-board" aria-pressed={tab === "board"} onClick={() => setTab("board")}>
          Board
        </button>
        <button type="button" data-testid="tab-archive" aria-pressed={tab === "archive"} onClick={() => setTab("archive")}>
          Archive
        </button>
      </nav>
      {tab === "board" ? <BoardPage /> : <ArchivePage />}
    </div>
  );
}
