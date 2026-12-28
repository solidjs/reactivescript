import { useState } from "react";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { cancelOrder, fetchOrder, fetchOrders } from "./api";
import { cartKey, usd, useShownCart, type Change } from "./cart";

const ordersKey = ["orders"] as const;

export default function OrdersPage() {
  const orders = useQuery({ queryKey: ordersKey, queryFn: fetchOrders, gcTime: 0 });
  const [selected, setSelected] = useState<number | null>(null);
  // cancels in the air show at once; an accepted one stays pending until the list has been asked again
  const cancelling = useMutationState({ filters: { mutationKey: ["cancel"], status: "pending" }, select: m => m.state.variables as number });
  const rows = orders.data?.map(o => (cancelling.includes(o.id) ? { ...o, status: "cancelled" as const } : o));
  const row = rows?.find(o => o.id === selected);

  return (
    <section>
      <div data-testid="orders">
        {orders.isPending ? <p>loading orders</p> : orders.isError ? <p>orders error: {orders.error.message}</p> : (
          <ul>
            {rows!.map(o => (
              <li key={o.id}>
                <button type="button" data-testid="order" onClick={() => setSelected(o.id)}>#{o.id} · {o.items} items · {usd(o.total)} · {o.status}</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div data-testid="order-detail">
        {row ? <OrderDetail key={row.id} id={row.id} status={row.status} /> : <p>select an order</p>}
      </div>
    </section>
  );
}

// Mounted per selected order (key), so its errors end with the selection.
function OrderDetail({ id, status }: { id: number; status: "placed" | "cancelled" }) {
  const client = useQueryClient();
  const detail = useQuery({ queryKey: ["order", id], queryFn: () => fetchOrder(id), gcTime: 0 });
  const cart = useShownCart();
  const cancel = useMutation({
    mutationKey: ["cancel"],
    mutationFn: (orderId: number) => cancelOrder(orderId),
    onSuccess: () => client.invalidateQueries({ queryKey: ordersKey }),
  });
  const again = useMutation<unknown, Error, Change>({ mutationKey: cartKey });

  return (
    <>
      <h2>order #{id}</h2>
      <p>{status}</p>
      {detail.isPending ? <p>loading order</p> : detail.isError ? <p>order error: {detail.error.message}</p> : (
        <>
          <ul>{detail.data.lines.map(l => <li key={l.sku} data-testid="order-line">{l.name} × {l.qty}</li>)}</ul>
          {status === "placed" && <button type="button" data-testid="cancel" onClick={() => cancel.mutate(id)}>cancel</button>}{" "}
          <button type="button" data-testid="reorder" disabled={!cart.canChange} onClick={() => again.mutate({ kind: "reorder", id, lines: detail.data.lines })}>reorder</button>
        </>
      )}
      {cancel.isError && <p>cancel error: {cancel.error.message}</p>}
      {again.isError && <p>reorder error: {again.error.message}</p>}
    </>
  );
}
