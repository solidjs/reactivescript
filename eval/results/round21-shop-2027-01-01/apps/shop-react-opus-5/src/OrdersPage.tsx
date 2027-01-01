import { useCallback } from "react";
import { fetchOrder, fetchOrders, type Order } from "./api.js";
import { usd } from "./money";
import { canChange, useShop } from "./shop";
import { useLoad } from "./useLoad";

export function OrdersPage() {
  const [state, shop] = useShop();
  const answer = useLoad(fetchOrders, state.ordersPlaced);
  const orders = answer && "data" in answer
    ? answer.data.map((o): Order => (state.cancelled.has(o.id) ? { ...o, status: "cancelled" } : o))
    : [];
  const selected = orders.find(o => o.id === state.selected);
  return (
    <main>
      <div data-testid="orders">
        {!answer ? <p role="status">loading orders</p>
          : "error" in answer ? <p role="alert">{`orders error: ${answer.error}`}</p>
          : (
            <ul>
              {orders.map(o => (
                <li key={o.id}>
                  <button type="button" data-testid="order" aria-pressed={o.id === state.selected}
                    onClick={() => shop.selectOrder(o.id)}>
                    {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
                  </button>
                </li>
              ))}
            </ul>
          )}
      </div>
      <section data-testid="order-detail" aria-label="Order">
        {selected ? <OrderDetail key={selected.id} order={selected} /> : "select an order"}
      </section>
    </main>
  );
}

function OrderDetail({ order: { id, status } }: { order: Order }) {
  const [state, shop] = useShop();
  const detail = useLoad(useCallback(() => fetchOrder(id), [id]));
  return (
    <>
      <div className="row">
        <span>{`order #${id} · ${status}`}</span>
        {status === "placed" && (
          <button type="button" data-testid="cancel" onClick={() => shop.cancelOrder(id)}>cancel</button>
        )}
      </div>
      {!detail ? <p role="status">loading order</p>
        : "error" in detail ? <p role="alert">{`order error: ${detail.error}`}</p>
        : (
          <>
            <ul>
              {detail.data.lines.map(l => <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>)}
            </ul>
            <button type="button" data-testid="reorder" disabled={!canChange(state)}
              onClick={() => shop.reorder(id, detail.data.lines)}>reorder</button>
          </>
        )}
      {state.cancelError !== null && <p role="alert">{`cancel error: ${state.cancelError}`}</p>}
      {state.reorderError !== null && <p role="alert">{`reorder error: ${state.reorderError}`}</p>}
    </>
  );
}
