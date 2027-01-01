import type { Order } from "./api.js";
import { usd } from "./cart.js";
import { canChangeCart, statusOf } from "./store.js";
import type { State, Store } from "./store.js";

type Props = { state: State; store: Store };

export function OrdersPage({ state, store }: Props) {
  const { orders, selected } = state;
  const order = orders.status === "ready" ? orders.data.find(o => o.id === selected) : undefined;
  return (
    <section aria-label="Orders">
      <div data-testid="orders" aria-busy={orders.status === "loading"}>
        {orders.status === "loading" && <p>loading orders</p>}
        {orders.status === "error" && <p role="alert">{`orders error: ${orders.message}`}</p>}
        {orders.status === "ready" && (
          <ul>
            {orders.data.map(o => (
              <li key={o.id}>
                <button type="button" data-testid="order" aria-pressed={o.id === selected} onClick={() => store.selectOrder(o.id)}>
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(state, o)}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div data-testid="order-detail" className="detail">
        {order ? <OrderDetail state={state} store={store} order={order} /> : <p>select an order</p>}
      </div>
    </section>
  );
}

function OrderDetail({ state, store, order }: Props & { order: Order }) {
  const { detail, cancelError, reorderError } = state;
  const status = statusOf(state, order);
  return (
    <>
      <h2>{`order #${order.id}`}</h2>
      <p>{status}</p>
      {detail.status === "loading" && <p>loading order</p>}
      {detail.status === "error" && <p role="alert">{`order error: ${detail.message}`}</p>}
      {detail.status === "ready" && (
        <ul>
          {detail.data.map(l => <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>)}
        </ul>
      )}
      <div className="row">
        {status === "placed" && (
          <button type="button" data-testid="cancel" onClick={() => store.cancelOrder(order.id)}>Cancel order</button>
        )}
        {detail.status === "ready" && (
          <button type="button" data-testid="reorder" disabled={!canChangeCart(state)} onClick={() => store.reorder(order.id)}>Order again</button>
        )}
      </div>
      {cancelError !== null && <p role="alert">{`cancel error: ${cancelError}`}</p>}
      {reorderError !== null && <p role="alert">{`reorder error: ${reorderError}`}</p>}
    </>
  );
}
