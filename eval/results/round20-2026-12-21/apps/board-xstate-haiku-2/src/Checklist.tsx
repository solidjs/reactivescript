import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { checklistMachine } from "./machines/checklistMachine";

export function Checklist({ actor }: { actor: ActorRefFrom<typeof checklistMachine> }) {
  const snap = useSelector(actor, (current) => current);
  const { items, draft, itemError, loadError } = snap.context;

  if (snap.matches("loading")) return <div data-testid="checklist">loading checklist</div>;
  if (snap.matches("failed")) return <div data-testid="checklist">{`checklist error: ${loadError}`}</div>;

  const done = items.filter((item) => item.done).length;
  return (
    <div data-testid="checklist">
      <ul>
        {items.map((item) => (
          <li key={item.key}>
            <span data-testid="item">
              {item.id === null ? `[ ] ${item.text} (adding…)` : `${item.done ? "[x]" : "[ ]"} ${item.text}`}
            </span>
            {item.id !== null && (
              <button type="button" data-testid="toggle" onClick={() => actor.send({ type: "toggle", key: item.key })}>
                toggle
              </button>
            )}
          </li>
        ))}
      </ul>
      <p data-testid="progress">{`${done}/${items.length} done`}</p>
      <input
        data-testid="item-input"
        value={draft}
        onChange={(event) => actor.send({ type: "typeDraft", text: event.target.value })}
      />
      <button type="button" data-testid="add-item" onClick={() => actor.send({ type: "addItem" })}>
        add
      </button>
      {itemError && <p role="alert">{itemError}</p>}
    </div>
  );
}
