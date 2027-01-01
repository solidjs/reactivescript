import { useQuery } from "@tanstack/react-query";
import { fetchOrder, fetchOrders } from "./api.js";
import type { Order } from "./api.js";
import { usd } from "./format";
import { canChangeCart, useShop } from "./shop";

export function OrdersPage() {
  const { shop, state } = useShop();
  const { data, error, isFetching } = useQuery({ queryKey: ["orders", state.visit], queryFn: fetchOrders });
  const orders = data?.map(o => (state.cancelled.has(o.id) ? { ...o, status: "cancelled" as const } : o));
  const selected = orders?.find(o => o.id === state.selected);

  return (
    <main>
      <h1>Orders</h1>
      <section data-testid="orders" aria-busy={isFetching}>
        {!data && !error && <p role="status">loading orders</p>}
        {error && <p role="alert">{`orders error: ${error.message}`}</p>}
        {orders && (
          <ul>
            {orders.map(o => (
              <li key={o.id}>
                <button type="button" data-testid="order" aria-pressed={o.id === state.selected} onClick={() => shop.select(o.id)}>
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section data-testid="order-detail" aria-label="Order detail">
        {selected ? <OrderDetail order={selected} /> : <p>select an order</p>}
      </section>
    </main>
  );
}

function OrderDetail({ order }: { order: Order }) {
  const { shop, state } = useShop();
  const { id, status } = order;
  const { data, error, isFetching } = useQuery({
    queryKey: ["order", state.visit, id],
    queryFn: () => fetchOrder(id),
  });

  return (
    <>
      <h2>{`order #${id}`}</h2>
      <p>{status}</p>
      {!data && isFetching && <p role="status">loading order</p>}
      {!isFetching && error && <p role="alert">{`order error: ${error.message}`}</p>}
      {data && (
        <ul>
          {data.lines.map(l => <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>)}
        </ul>
      )}
      <div className="row">
        {status === "placed" && (
          <button type="button" data-testid="cancel" onClick={() => void shop.cancel(id)}>cancel</button>
        )}
        {data && (
          <button type="button" data-testid="reorder" disabled={!canChangeCart(state)} onClick={() => shop.reorder(id, data.lines)}>
            reorder
          </button>
        )}
      </div>
      {state.detailErrors.map(e => <p key={e.kind} role="alert">{`${e.kind} error: ${e.message}`}</p>)}
    </>
  );
}
