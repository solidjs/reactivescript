import { fetchOrder, fetchOrders } from "./api.js";
import type { Order } from "./api.js";
import { usd } from "./money.js";
import { canChangeCart } from "./shop.js";
import type { Shop, ShopState } from "./shop.js";
import { useLoad } from "./useLoad.js";

type Props = { shop: Shop; state: ShopState };

export function OrdersPage({ shop, state }: Props) {
  const [list] = useLoad(fetchOrders, undefined);
  // A cancellation made here outlives the list it was made on: it may be answered after the page is reopened.
  const isCancelled = (id: number) => state.cancelling.includes(id) || state.cancelled.includes(id);
  const orders = list.status === "ready" ? list.data.map((o): Order => (isCancelled(o.id) ? { ...o, status: "cancelled" } : o)) : [];
  const selected = orders.find(o => o.id === state.selectedOrder);

  return (
    <main>
      <h1>Orders</h1>
      <div data-testid="orders" aria-busy={list.status === "loading"}>
        {list.status === "loading" && <p>loading orders</p>}
        {list.status === "error" && <p role="alert">{`orders error: ${list.message}`}</p>}
        {list.status === "ready" && (
          <ul>
            {orders.map(o => (
              <li key={o.id}>
                <button type="button" data-testid="order" aria-pressed={o.id === selected?.id} onClick={() => shop.selectOrder(o.id)}>
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <section data-testid="order-detail" aria-label="Order detail">
        {selected ? <OrderDetail key={selected.id} shop={shop} state={state} order={selected} /> : <p>select an order</p>}
      </section>
    </main>
  );
}

function OrderDetail({ shop, state, order }: Props & { order: Order }) {
  const [detail] = useLoad(fetchOrder, order.id);
  return (
    <>
      <h2>{`order #${order.id}`}</h2>
      <p>{order.status}</p>
      {detail.status === "loading" && <p>loading order</p>}
      {detail.status === "error" && <p role="alert">{`order error: ${detail.message}`}</p>}
      {detail.status === "ready" && (
        <ul>
          {detail.data.lines.map(l => (
            <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>
          ))}
        </ul>
      )}
      {order.status === "placed" && (
        <button type="button" data-testid="cancel" onClick={() => shop.cancelOrder(order.id)}>cancel</button>
      )}
      {detail.status === "ready" && (
        <button
          type="button"
          data-testid="reorder"
          disabled={!canChangeCart(state)}
          onClick={() => shop.reorder(order.id, detail.data.lines)}
        >
          reorder
        </button>
      )}
      {state.orderError && <p role="alert">{`${state.orderError.kind} error: ${state.orderError.message}`}</p>}
    </>
  );
}
