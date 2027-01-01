import { useMachine, useSelector } from "@xstate/react";
import type { CancellationsRef } from "./cancellationsMachine";
import { canChange, type CartRef } from "./cartMachine";
import { usd } from "./format";
import { ordersMachine } from "./ordersMachine";

export function OrdersPage({ cartRef, cancellationsRef }: { cartRef: CartRef; cancellationsRef: CancellationsRef }) {
  const [page, send] = useMachine(ordersMachine, { input: { cartRef, cancellationsRef } });
  const cancelled = useSelector(cancellationsRef, s => s.context.cancelled);
  const cartOpen = useSelector(cartRef, canChange);
  const { selectedId, lines, ordersError, linesError, cancelError, reorderError } = page.context;
  const orders = page.context.orders.map(o =>
    cancelled.includes(o.id) ? { ...o, status: "cancelled" as const } : o,
  );
  const selected = orders.find(o => o.id === selectedId);

  return (
    <section>
      <div data-testid="orders">
        {page.matches({ list: "loading" }) && <p>loading orders</p>}
        {page.matches({ list: "failed" }) && <p role="alert">{`orders error: ${ordersError}`}</p>}
        {page.matches({ list: "ready" }) && (
          <ul>
            {orders.map(o => (
              <li key={o.id}>
                <button
                  type="button"
                  data-testid="order"
                  aria-pressed={o.id === selectedId}
                  onClick={() => send({ type: "select", orderId: o.id })}
                >
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div data-testid="order-detail">
        {selected === undefined ? (
          <p>select an order</p>
        ) : (
          <>
            <h2>{`order #${selected.id}`}</h2>
            <p>{selected.status}</p>
            {page.matches({ detail: "loading" }) && <p>loading order</p>}
            {page.matches({ detail: "failed" }) && <p role="alert">{`order error: ${linesError}`}</p>}
            {page.matches({ detail: "ready" }) && (
              <>
                <ul>
                  {lines.map(l => (
                    <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>
                  ))}
                </ul>
                <button type="button" data-testid="reorder" disabled={!cartOpen} onClick={() => send({ type: "reorder" })}>
                  reorder
                </button>
              </>
            )}
            {selected.status === "placed" && (
              <button type="button" data-testid="cancel" onClick={() => send({ type: "cancel" })}>
                cancel
              </button>
            )}
            {cancelError !== null && <p role="alert">{`cancel error: ${cancelError}`}</p>}
            {reorderError !== null && <p role="alert">{`reorder error: ${reorderError}`}</p>}
          </>
        )}
      </div>
    </section>
  );
}
