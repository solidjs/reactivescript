import { useState } from "react";
import { fetchOrder, fetchOrders } from "./api.js";
import type { Order } from "./api.js";
import { usd } from "./money";
import { canChangeCart } from "./shop";
import type { Shop, ShopState } from "./shop";
import { useLoad } from "./useLoad";

type Props = { shop: Shop; state: ShopState };
// The version only says when to ask again.
const loadOrders: (version: number) => Promise<Order[]> = () => fetchOrders();

export function OrdersPage({ shop, state }: Props) {
  const { load } = useLoad(loadOrders, state.ordersVersion);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const orders = (load.status === "ready" ? load.data : []).map(
    (order): Order => (state.cancelled.has(order.id) ? { ...order, status: "cancelled" } : order),
  );
  const selected = orders.find(order => order.id === selectedId);

  const select = (id: number) => {
    if (id === selectedId) return;
    shop.clearOrderFailures();
    setSelectedId(id);
  };

  return (
    <main>
      <div data-testid="orders">
        {load.status === "loading" && "loading orders"}
        {load.status === "failed" && <span role="alert">orders error: {load.message}</span>}
        {load.status === "ready" && (
          <ul>
            {orders.map(order => (
              <li key={order.id}>
                <button type="button" data-testid="order" aria-pressed={order.id === selectedId} onClick={() => select(order.id)}>
                  {`#${order.id} · ${order.items} items · ${usd(order.total)} · ${order.status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <section data-testid="order-detail" aria-label="Order">
        {selected ? <OrderDetail key={selected.id} order={selected} shop={shop} state={state} /> : "select an order"}
      </section>
    </main>
  );
}

function OrderDetail({ order, shop, state }: Props & { order: Order }) {
  const { load } = useLoad(fetchOrder, order.id);
  return (
    <>
      <p>{`order #${order.id} · ${order.status}`}</p>
      {load.status === "loading" && <p>loading order</p>}
      {load.status === "failed" && <p role="alert">order error: {load.message}</p>}
      {load.status === "ready" && (
        <>
          <ul>
            {load.data.lines.map(line => (
              <li key={line.sku} data-testid="order-line">{`${line.name} × ${line.qty}`}</li>
            ))}
          </ul>
          <button type="button" data-testid="reorder" disabled={!canChangeCart(state)} onClick={() => shop.reorder(order.id, load.data.lines)}>
            order again
          </button>
        </>
      )}
      {order.status === "placed" && (
        <button type="button" data-testid="cancel" onClick={() => void shop.cancelOrder(order.id)}>cancel</button>
      )}
      {state.orderFailures
        .filter(failure => failure.orderId === order.id)
        .map(failure => (
          <p key={failure.kind} role="alert">{`${failure.kind} error: ${failure.message}`}</p>
        ))}
    </>
  );
}
