import { useState } from "react";
import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { checklistMachine } from "./checklist.js";

type ChecklistRef = ActorRefFrom<typeof checklistMachine>;

/** The selected card's checklist. It is keyed by card id by the parent, so a new selection starts it afresh. */
export function ChecklistView({ actor }: { actor: ChecklistRef }) {
  const status = useSelector(actor, (s) => s.value);
  const items = useSelector(actor, (s) => s.context.items);
  const error = useSelector(actor, (s) => s.context.error);
  const itemError = useSelector(actor, (s) => s.context.itemError);
  const [text, setText] = useState("");

  const done = items.filter((i) => i.done).length;

  return (
    <div data-testid="checklist">
      {status === "loading" && <p>loading checklist</p>}
      {status === "error" && <p role="alert">{`checklist error: ${error ?? ""}`}</p>}
      {status === "loaded" && (
        <>
          <ul style={{ listStyle: "none", padding: 0 }}>
            {items.map((item) => (
              <li key={item.key} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <span data-testid="item">{`[${item.done ? "x" : " "}] ${item.text}${item.id === undefined ? " (adding…)" : ""}`}</span>
                {item.id !== undefined && (
                  <button type="button" data-testid="toggle" onClick={() => actor.send({ type: "TOGGLE", key: item.key })}>
                    toggle
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p data-testid="progress">{`${done}/${items.length} done`}</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim() === "") return;
              actor.send({ type: "ADD_ITEM", text });
              setText("");
            }}
          >
            <input data-testid="item-input" value={text} onChange={(e) => setText(e.target.value)} />{" "}
            <button type="submit" data-testid="add-item">
              add item
            </button>
          </form>
        </>
      )}
      {itemError && <p role="alert">{itemError}</p>}
    </div>
  );
}
