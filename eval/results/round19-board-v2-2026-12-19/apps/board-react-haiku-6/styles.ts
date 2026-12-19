import type { CSSProperties } from "react";

export const S: Record<string, CSSProperties> = {
  page: { padding: 16, fontFamily: "system-ui, sans-serif", maxWidth: 1100, margin: "0 auto", color: "#1d2433" },
  tabs: { display: "flex", gap: 8, marginBottom: 16 },
  tab: { padding: "8px 14px", border: "1px solid #c5cbd6", borderRadius: 6, background: "#fff", cursor: "pointer" },
  tabActive: { background: "#1d2433", color: "#fff" },
  board: { display: "flex", flexDirection: "column", gap: 16 },
  columns: { display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" },
  column: { flex: "1 1 240px", minWidth: 0, background: "#f3f5f9", borderRadius: 8, padding: 12, display: "flex", flexDirection: "column", gap: 8 },
  heading: { fontSize: 16, margin: "0 0 4px" },
  cardRow: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
  card: { flex: "1 1 160px", minWidth: 0, textAlign: "left", padding: "8px 10px", border: "1px solid #d5dae3", borderRadius: 6, background: "#fff", font: "inherit", overflowWrap: "anywhere" },
  moves: { display: "flex", gap: 4 },
  detail: { background: "#fff", border: "1px solid #d5dae3", borderRadius: 8, padding: 16 },
  row: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
  error: { color: "#b42318", margin: "6px 0" },
  muted: { color: "#667085" },
  h2: { margin: "0 0 4px", fontSize: 18, overflowWrap: "anywhere" },
};
