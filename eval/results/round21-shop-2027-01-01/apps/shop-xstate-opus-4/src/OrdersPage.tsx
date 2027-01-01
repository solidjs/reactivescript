import { useEffect } from "react";
import { useMachine } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { Order } from "./api.js";
import type { appMachine } from "./appMachine";
import { usd } from "./cart";
import { orderLinesMachine, ordersMachine } from "./pageMachines";
import type { AppProps } from "./ShopPage";

export function OrdersPage({ state, send, app }: AppProps & { app: ActorRefFrom<typeof appMachine> }) {
  const [page, sendPage] = useMachine(ordersMachine);
  const { selectedOrder, cancelling, cancelled } = state.context;

  // An order placed from the cart page may be accepted while this page is open.
  useEffect(() => {
    const subscription = app.on("orderPlaced", () => sendPage({ type: "refresh" }));
    return () => subscription.unsubscribe();
  }, [app, sendPage]);

  const orders = page.context.orders.map((o): Order =>
    cancelling.includes(o.id) || cancelled.includes(o.id) ? { ...o, status: "cancelled" } : o,
  );
  const selected = orders.find(o => o.id === selectedOrder);

  return (
    <section>
      <div data-testid="orders">
        {page.matches("loading") && <p>loading orders</p>}
        {page.matches("failed") && (
          <>
            <p role="alert">{`orders error: ${page.context.error}`}</p>
            <button type="button" onClick={() => sendPage({ type: "refresh" })}>Try again</button>
          </>
        )}
        {page.matches("ready") && (
          <ul>
            {orders.map(o => (
              <li key={o.id}>
                <button type="button" data-testid="order" aria-pressed={o.id === selectedOrder}
                  onClick={() => send({ type: "order.select", id: o.id })}>
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div data-testid="order-detail">
        {selected ? <OrderDetail key={selected.id} order={selected} state={state} send={send} /> : <p>select an order</p>}
      </div>
    </section>
  );
}

function OrderDetail({ order, state, send }: AppProps & { order: Order }) {
  const [detail, sendDetail] = useMachine(orderLinesMachine, { input: { id: order.id } });
  const { lines, error } = detail.context;
  const { cancelError, reorderError } = state.context;

  return (
    <>
      <h2>{`order #${order.id}`}</h2>
      <p>{order.status}</p>
      {order.status === "placed" && (
        <button type="button" data-testid="cancel" onClick={() => send({ type: "order.cancel", id: order.id })}>
          Cancel order
        </button>
      )}
      {cancelError && <p role="alert">{`cancel error: ${cancelError.message}`}</p>}
      {detail.matches("loading") && <p>loading order</p>}
      {detail.matches("failed") && (
        <>
          <p role="alert">{`order error: ${error}`}</p>
          <button type="button" onClick={() => sendDetail({ type: "retry" })}>Try again</button>
        </>
      )}
      {detail.matches("ready") && (
        <>
          <ul>
            {lines.map(l => <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>)}
          </ul>
          <button type="button" data-testid="reorder" disabled={!state.matches({ ready: "open" })}
            onClick={() => send({ type: "order.reorder", id: order.id, lines })}>
            Add to cart again
          </button>
        </>
      )}
      {reorderError && <p role="alert">{`reorder error: ${reorderError.message}`}</p>}
    </>
  );
}
