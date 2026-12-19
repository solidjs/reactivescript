import { useEffect, useState } from "react";
import { fetchArchived, restoreCard, type Archived } from "./api.js";
import { errorText } from "./boardState";
import { S } from "./styles";

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; cards: Archived[] };

function insertAt<T>(list: T[], index: number, item: T): T[] {
  const at = Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, at), item, ...list.slice(at)];
}

export default function ArchivePage() {
  const [list, setList] = useState<ListState>({ status: "loading" });
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchArchived().then(
      cards => {
        if (live) setList({ status: "ready", cards });
      },
      (e: unknown) => {
        if (live) setList({ status: "error", message: `archive error: ${errorText(e)}` });
      },
    );
    return () => {
      live = false;
    };
  }, []);

  async function restore(card: Archived, index: number) {
    setRestoreError(null);
    setList(s => (s.status === "ready" ? { status: "ready", cards: s.cards.filter(c => c.id !== card.id) } : s));
    try {
      await restoreCard(card.id);
    } catch (e) {
      setList(s => (s.status === "ready" ? { status: "ready", cards: insertAt(s.cards, index, card) } : s));
      setRestoreError(`restore error: ${errorText(e)}`);
    }
  }

  return (
    <div style={S.board}>
      <section data-testid="archived" style={S.board}>
        {list.status === "loading" && <p style={S.muted}>loading archive</p>}
        {list.status === "error" && <p style={S.error}>{list.message}</p>}
        {list.status === "ready" &&
          list.cards.map((card, index) => (
            <div key={card.id} style={S.cardRow}>
              <div data-testid="archived-card" style={S.card}>{`#${card.id} ${card.title}`}</div>
              <button type="button" data-testid="restore" onClick={() => void restore(card, index)}>
                restore
              </button>
            </div>
          ))}
      </section>
      {restoreError && <p style={S.error}>{restoreError}</p>}
    </div>
  );
}
