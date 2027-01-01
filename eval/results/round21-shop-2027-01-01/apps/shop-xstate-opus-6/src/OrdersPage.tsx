import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { usd, type ChangeRequest } from "./cart";
import type { ordersMachine } from "./ordersMachine";

type Props = {
  page: ActorRefFrom<typeof ordersMachine>;
  cancels: Record<number, "pending" | "accepted">;
  editable: boolean;
  cancel: (order: number) => void;
  change: (request: ChangeRequest) => void;
};

export function OrdersPage({ page, cancels, editable, cancel, change }: Props) {
  const state = useSelector(page, s => s);
  const { listError, selected, lines, detailError, cancelError, reorderError } = state.context;
  const orders = state.context.orders.map(o => (cancels[o.id] ? { ...o, status: "cancelled" as const } : o));
  const status = orders.find(o => o.id === selected)?.status;

  return (
    <section aria-label="orders">
      <div data-testid="orders">
        {state.matches({ list: "loading" }) && <p>loading orders</p>}
        {state.matches({ list: "failed" }) && <p role="alert">{`orders error: ${listError}`}</p>}
        {state.matches({ list: "ready" }) && (
          <ul>
            {orders.map(o => (
              <li key={o.id}>
                <button
                  type="button"
                  data-testid="order"
                  aria-pressed={o.id === selected}
                  onClick={() => page.send({ type: "select", order: o.id })}
                >
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div data-testid="order-detail">
        {selected === null ? (
          <p>select an order</p>
        ) : (
          <>
            <h2>{status ? `order #${selected} · ${status}` : `order #${selected}`}</h2>
            {state.matches({ detail: "loading" }) && <p>loading order</p>}
            {state.matches({ detail: "failed" }) && <p role="alert">{`order error: ${detailError}`}</p>}
            {state.matches({ detail: "ready" }) && (
              <ul>
                {lines.map(line => (
                  <li key={line.sku} data-testid="order-line">{`${line.name} × ${line.qty}`}</li>
                ))}
              </ul>
            )}
            {status === "placed" && (
              <button type="button" data-testid="cancel" onClick={() => cancel(selected)}>
                cancel
              </button>
            )}
            {state.matches({ detail: "ready" }) && (
              <button
                type="button"
                data-testid="reorder"
                disabled={!editable}
                onClick={() => change({ kind: "reorder", order: selected, lines })}
              >
                reorder
              </button>
            )}
            {cancelError && <p role="alert">{`cancel error: ${cancelError.message}`}</p>}
            {reorderError && <p role="alert">{`reorder error: ${reorderError.message}`}</p>}
          </>
        )}
      </div>
    </section>
  );
}
