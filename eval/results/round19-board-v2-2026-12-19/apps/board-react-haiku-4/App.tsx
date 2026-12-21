import { useState, type CSSProperties } from "react";
import ArchivePage from "./ArchivePage";
import BoardPage from "./BoardPage";

type Page = "board" | "archive";

/** The two pages. Leaving a page unmounts it, so opening it again starts it afresh. */
export default function App() {
  const [page, setPage] = useState<Page>("board");

  return (
    <main style={styles.main}>
      <nav style={styles.tabs}>
        <button
          type="button"
          data-testid="tab-board"
          aria-pressed={page === "board"}
          onClick={() => setPage("board")}
          style={{ ...styles.tab, ...(page === "board" ? styles.tabActive : {}) }}
        >
          Board
        </button>
        <button
          type="button"
          data-testid="tab-archive"
          aria-pressed={page === "archive"}
          onClick={() => setPage("archive")}
          style={{ ...styles.tab, ...(page === "archive" ? styles.tabActive : {}) }}
        >
          Archive
        </button>
      </nav>
      {page === "board" ? <BoardPage /> : <ArchivePage />}
    </main>
  );
}

const styles = {
  main: { fontFamily: "system-ui, sans-serif", padding: 16, maxWidth: 1100, margin: "0 auto", color: "#111827" } satisfies CSSProperties,
  tabs: { display: "flex", gap: 8, marginBottom: 16 } satisfies CSSProperties,
  tab: { padding: "6px 14px", cursor: "pointer", background: "#fff", border: "1px solid #d1d5db", borderRadius: 6 } satisfies CSSProperties,
  tabActive: { background: "#2563eb", border: "1px solid #2563eb", color: "#fff" } satisfies CSSProperties,
};
