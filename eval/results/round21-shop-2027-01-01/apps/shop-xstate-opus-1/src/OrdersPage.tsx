import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { Order } from "./api.js";
import { usd } from "./format";
import type { ordersMachine } from "./ordersMachine";

type Props = { page: ActorRefFrom<typeof ordersMachine>; cancelled: number[]; canReorder: boolean };

export function OrdersPage({ page, cancelled, canReorder }: Props) {
  const snapshot = useSelector(page, s => s);
  const { context } = snapshot;
  const orders = [...context.placed.filter(p => !context.orders.some(o => o.id === p.id)), ...context.orders].map(
    (order): Order => (cancelled.includes(order.id) ? { ...order, status: "cancelled" } : order),
  );
  const selected = orders.find(o => o.id === context.selectedId);

  return (
    <>
      <div data-testid="orders">
        {snapshot.matches({ list: "loading" }) && <p>loading orders</p>}
        {snapshot.matches({ list: "failed" }) && <p role="alert">{`orders error: ${context.listError}`}</p>}
        {snapshot.matches({ list: "loaded" }) && (
          <ul>
            {orders.map(({ id, items, total, status }) => (
              <li key={id}>
                <button
                  type="button"
                  data-testid="order"
                  aria-pressed={id === context.selectedId}
                  onClick={() => page.send({ type: "select", orderId: id })}
                >
                  {`#${id} · ${items} items · ${usd(total)} · ${status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <section data-testid="order-detail">
        {!selected ? (
          <p>select an order</p>
        ) : (
          <>
            <h2>{`order #${selected.id}`}</h2>
            <p>{selected.status}</p>
            {snapshot.matches({ detail: "loading" }) && <p>loading order</p>}
            {snapshot.matches({ detail: "failed" }) && <p role="alert">{`order error: ${context.linesError}`}</p>}
            {snapshot.matches({ detail: "loaded" }) && (
              <>
                <ul>
                  {context.lines.map(({ sku, name, qty }) => (
                    <li key={sku} data-testid="order-line">{`${name} × ${qty}`}</li>
                  ))}
                </ul>
                <button
                  type="button"
                  data-testid="reorder"
                  disabled={!canReorder}
                  onClick={() => page.send({ type: "reorder" })}
                >
                  reorder
                </button>
              </>
            )}
            {selected.status === "placed" && (
              <button type="button" data-testid="cancel" onClick={() => page.send({ type: "cancel" })}>
                cancel
              </button>
            )}
            {context.actionError && (
              <p role="alert">{`${context.actionError.kind} error: ${context.actionError.message}`}</p>
            )}
          </>
        )}
      </section>
    </>
  );
}
