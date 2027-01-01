import { type Order, fetchOrder, fetchOrders } from "./api.js";
import { usd } from "./format";
import { type Shop, type ShopState, canChangeCart } from "./store";
import { useLoad } from "./useLoad";

export function OrdersPage({ shop, state }: { shop: Shop; state: ShopState }) {
  const [list] = useLoad(fetchOrders, undefined);

  const orders: Order[] = list.status !== "ready" ? [] : [
    ...state.newOrders.filter(n => !list.data.some(o => o.id === n.id)),
    ...list.data,
  ].map(o => (state.cancelled.has(o.id) ? { ...o, status: "cancelled" } : o));
  const selected = orders.find(o => o.id === state.selectedOrder);

  return (
    <main>
      <div data-testid="orders" aria-busy={list.status === "loading"}>
        {list.status === "loading" && <p>loading orders</p>}
        {list.status === "failed" && <p role="alert">{`orders error: ${list.message}`}</p>}
        {list.status === "ready" && (
          <ul>
            {orders.map(o => (
              <li key={o.id}>
                <button type="button" data-testid="order" aria-pressed={o === selected} onClick={() => shop.selectOrder(o.id)}>
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <section data-testid="order-detail" aria-label="Order">
        {selected ? <OrderDetail key={selected.id} shop={shop} state={state} order={selected} /> : <p>select an order</p>}
      </section>
    </main>
  );
}

function OrderDetail({ shop, state, order }: { shop: Shop; state: ShopState; order: Order }) {
  const [detail] = useLoad(fetchOrder, order.id);
  const { cancel, reorder } = state.errors;

  return (
    <>
      <h2>{`order #${order.id}`}</h2>
      <p>{order.status}</p>
      {detail.status === "loading" && <p>loading order</p>}
      {detail.status === "failed" && <p role="alert">{`order error: ${detail.message}`}</p>}
      {detail.status === "ready" && (
        <>
          <ul>
            {detail.data.lines.map(l => <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>)}
          </ul>
          <button type="button" data-testid="reorder" disabled={!canChangeCart(state)}
            onClick={() => shop.reorder(order.id, detail.data.lines)}>reorder</button>
        </>
      )}
      {order.status === "placed" && (
        <button type="button" data-testid="cancel" onClick={() => shop.cancelOrder(order.id)}>cancel</button>
      )}
      {cancel && <p role="alert">{`cancel error: ${cancel.message}`}</p>}
      {reorder && <p role="alert">{`reorder error: ${reorder.message}`}</p>}
    </>
  );
}
