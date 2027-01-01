import { useMachine } from "@xstate/react";
import type { Order } from "./api.js";
import { AppContext, useCart } from "./AppContext";
import { usd } from "./format";
import { orderMachine, ordersMachine } from "./loadMachines";

export function OrdersPage() {
  const [state] = useMachine(ordersMachine, { input: {} });
  const app = AppContext.useActorRef();
  const { selectedOrder, cancels, cancelled } = AppContext.useSelector((snapshot) => snapshot.context);

  const orders = state.context.data?.map((order): Order => {
    const isCancelled = cancelled.includes(order.id) || cancels.some(({ orderId }) => orderId === order.id);
    return isCancelled ? { ...order, status: "cancelled" } : order;
  });
  const selected = orders?.find(({ id }) => id === selectedOrder);

  return (
    <main>
      <div data-testid="orders">
        {state.matches("failed") ? (
          <p role="alert">{`orders error: ${state.context.error}`}</p>
        ) : !orders ? (
          <p>loading orders</p>
        ) : (
          <ul>
            {orders.map(({ id, items, total, status }) => (
              <li key={id}>
                <button
                  type="button"
                  data-testid="order"
                  aria-pressed={id === selectedOrder}
                  onClick={() => app.send({ type: "order.select", orderId: id })}
                >
                  {`#${id} · ${items} items · ${usd(total)} · ${status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <section data-testid="order-detail" aria-label="Order">
        {selected ? <OrderDetail key={selected.id} order={selected} /> : <p>select an order</p>}
      </section>
    </main>
  );
}

function OrderDetail({ order: { id, status } }: { order: Order }) {
  const [state] = useMachine(orderMachine, { input: { id } });
  const app = AppContext.useActorRef();
  const errors = AppContext.useSelector((snapshot) => snapshot.context.errors);
  const { canChange } = useCart();
  const lines = state.context.data?.lines;

  return (
    <>
      <h2>{`order #${id}`}</h2>
      <p>{status}</p>
      {state.matches("failed") ? (
        <p role="alert">{`order error: ${state.context.error}`}</p>
      ) : !lines ? (
        <p>loading order</p>
      ) : (
        <ul>
          {lines.map((line) => (
            <li key={line.sku} data-testid="order-line">{`${line.name} × ${line.qty}`}</li>
          ))}
        </ul>
      )}
      {status === "placed" && (
        <button type="button" data-testid="cancel" onClick={() => app.send({ type: "order.cancel", orderId: id })}>
          cancel
        </button>
      )}
      {lines && (
        <button
          type="button"
          data-testid="reorder"
          disabled={!canChange}
          onClick={() => app.send({ type: "cart.change", change: { kind: "reorder", orderId: id, lines } })}
        >
          reorder
        </button>
      )}
      {errors.cancel && <p role="alert">{`cancel error: ${errors.cancel.message}`}</p>}
      {errors.reorder && <p role="alert">{`reorder error: ${errors.reorder.message}`}</p>}
    </>
  );
}
