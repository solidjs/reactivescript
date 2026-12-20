import { useState } from "react";
import { useMachine } from "@xstate/react";
import type { Column } from "./api.js";
import {
  boardMachine,
  COLUMNS,
  COLUMN_NAME,
  findRow,
  moveOptions,
  shownColumns,
  shownItems,
  type BoardContext,
  type Row,
  type Shown,
} from "./board";
import { nextOpId } from "./writes";

type Send = ReturnType<typeof useMachine<typeof boardMachine>>[1];
type Status = "loading" | "ready" | "error";

export function BoardPage() {
  const [snap, send] = useMachine(boardMachine);
  const ctx = snap.context;
  const shown = shownColumns(ctx);
  const status = (c: Column): Status =>
    snap.matches({ [c]: "loading" }) ? "loading" : snap.matches({ [c]: "error" }) ? "error" : "ready";
  const ready: Record<Column, boolean> = {
    todo: status("todo") === "ready",
    doing: status("doing") === "ready",
    done: status("done") === "ready",
  };
  const checklist: Status = snap.matches({ detail: { selected: "loading" } })
    ? "loading"
    : snap.matches({ detail: { selected: "error" } })
      ? "error"
      : "ready";
  const selected = ctx.selectedId === null ? undefined : findRow(shown, ctx.selectedId);

  return (
    <div className="board-page">
      <div className="columns" style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
        {COLUMNS.map(c => (
          <section key={c} data-testid={`col-${c}`} style={{ flex: 1, minWidth: 0 }}>
            <h2 data-testid={`head-${c}`}>
              {COLUMN_NAME[c]}
              {ready[c] ? ` (${shown[c].length})` : ""}
            </h2>
            {status(c) === "loading" && <p>loading</p>}
            {status(c) === "error" && (
              <p>
                error: {ctx.columnErrors[c]}{" "}
                <button data-testid={`retry-${c}`} onClick={() => send({ type: "RETRY", column: c })}>
                  retry
                </button>
              </p>
            )}
            {ready[c] && (
              <ul style={{ listStyle: "none", padding: 0 }}>
                {shown[c].map((row, idx) => (
                  <CardRow key={row.key} column={c} idx={idx} row={row} shown={shown} ready={ready} send={send} selectedId={ctx.selectedId} />
                ))}
              </ul>
            )}
            {c === "todo" && <AddCard enabled={ready.todo} send={send} addError={ctx.errors.add} />}
          </section>
        ))}
      </div>
      {ctx.errors.move && <p data-testid="move-error" role="alert">move error: {ctx.errors.move}</p>}
      {ctx.errors.archive && <p data-testid="archive-error" role="alert">archive error: {ctx.errors.archive}</p>}
      <aside data-testid="detail" style={{ marginTop: 16 }}>
        {selected === undefined ? (
          <p>select a card</p>
        ) : (
          <SelectedCard
            key={ctx.selections}
            column={selected.column}
            row={selected.row}
            ctx={ctx}
            checklist={checklist}
            send={send}
          />
        )}
      </aside>
    </div>
  );
}

function CardRow({
  column,
  idx,
  row,
  shown,
  ready,
  send,
  selectedId,
}: {
  column: Column;
  idx: number;
  row: Row;
  shown: Shown;
  ready: Record<Column, boolean>;
  send: Send;
  selectedId: number | null;
}) {
  const id = row.id;
  if (id === null) {
    return (
      <li>
        <div data-testid="card">{row.title} (adding…)</div>
      </li>
    );
  }
  const options = moveOptions(shown, column, idx, ready);
  return (
    <li style={{ marginBottom: 6 }}>
      <button
        type="button"
        data-testid="card"
        aria-pressed={selectedId === id}
        onClick={() => send({ type: "SELECT", id })}
      >
        #{id} {row.title} · {row.done}/{row.total}
      </button>
      <div>
        {options.map(o => (
          <button
            key={o.dir}
            type="button"
            data-testid={o.dir}
            disabled={o.disabled}
            onClick={() => send({ type: "MOVE", opId: nextOpId(), id, column: o.column, index: o.index })}
          >
            {o.dir}
          </button>
        ))}
      </div>
    </li>
  );
}

function AddCard({ enabled, send, addError }: { enabled: boolean; send: Send; addError: string | undefined }) {
  const [draft, setDraft] = useState("");
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        const title = draft.trim();
        if (!title || !enabled) return;
        send({ type: "ADD", opId: nextOpId(), title });
        setDraft("");
      }}
    >
      <input data-testid="new-card" value={draft} onChange={e => setDraft(e.target.value)} />
      <button type="submit" data-testid="add-card" disabled={!enabled}>
        add
      </button>
      {addError && <p data-testid="add-error" role="alert">add error: {addError}</p>}
    </form>
  );
}

function SelectedCard({
  column,
  row,
  ctx,
  checklist,
  send,
}: {
  column: Column;
  row: Row;
  ctx: BoardContext;
  checklist: Status;
  send: Send;
}) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const id = row.id;
  if (id === null) return null;
  const items = checklist === "ready" ? shownItems(ctx, id) : [];
  const done = items.filter(i => i.done).length;
  return (
    <div>
      <h2>
        #{id} {row.title}
      </h2>
      <p>in {COLUMN_NAME[column]}</p>
      <div>
        <input data-testid="title-input" value={title} onChange={e => setTitle(e.target.value)} />
        <button
          type="button"
          data-testid="rename"
          onClick={() => {
            const next = title.trim();
            if (!next) return;
            send({ type: "RENAME", opId: nextOpId(), id, title: next });
            setTitle("");
          }}
        >
          rename
        </button>
      </div>
      {ctx.errors.rename && <p role="alert">rename error: {ctx.errors.rename}</p>}
      <button type="button" data-testid="archive" onClick={() => send({ type: "ARCHIVE", opId: nextOpId(), id })}>
        archive
      </button>

      <section data-testid="checklist">
        {checklist === "loading" && <p>loading checklist</p>}
        {checklist === "error" && <p>checklist error: {ctx.checklistError}</p>}
        {checklist === "ready" && (
          <>
            <ul style={{ listStyle: "none", padding: 0 }}>
              {items.map(item => (
                <li key={item.key}>
                  <span data-testid="item">
                    {item.done ? "[x]" : "[ ]"} {item.text}
                    {item.id === null ? " (adding…)" : ""}
                  </span>{" "}
                  {item.id !== null && (
                    <button
                      type="button"
                      data-testid="toggle"
                      onClick={() =>
                        send({
                          type: "TOGGLE",
                          opId: nextOpId(),
                          cardId: id,
                          itemId: item.id ?? 0,
                          done: !item.done,
                        })
                      }
                    >
                      toggle
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p data-testid="progress">
              {done}/{items.length} done
            </p>
          </>
        )}
      </section>
      <form
        onSubmit={e => {
          e.preventDefault();
          const t = text.trim();
          if (!t || checklist !== "ready") return;
          send({ type: "ADD_ITEM", opId: nextOpId(), cardId: id, text: t });
          setText("");
        }}
      >
        <input
          data-testid="item-input"
          value={text}
          disabled={checklist !== "ready"}
          onChange={e => setText(e.target.value)}
        />
        <button type="submit" data-testid="add-item" disabled={checklist !== "ready"}>
          add item
        </button>
      </form>
      {ctx.errors.item && <p role="alert">item error: {ctx.errors.item}</p>}
    </div>
  );
}
