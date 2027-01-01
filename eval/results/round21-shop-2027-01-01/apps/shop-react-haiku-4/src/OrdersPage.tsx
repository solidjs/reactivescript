import { useEffect, useState } from "react";
import { cancelOrder, fetchOrder, fetchOrders } from "./api.js";
import type { Line, Order } from "./api.js";
import { type Async, canChange, messageOf, useCart, usd } from "./cart";

type Failure = { id: number; message: string };

export function OrdersPage() {
  const { store, state } = useCart();
  const [list, setList] = useState<Async<Order[]>>({ status: "loading" });
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ id: number; value: Async<Line[]> } | null>(null);
  /** orders the user has cancelled: shown as cancelled until the server declines */
  const [cancelled, setCancelled] = useState<Record<number, true>>({});
  const [cancelError, setCancelError] = useState<Failure | null>(null);
  const [reorderError, setReorderError] = useState<Failure | null>(null);

  useEffect(() => {
    let live = true;
    fetchOrders().then(
      orders => {
        if (live) setList({ status: "ok", value: orders });
      },
      e => {
        if (live) setList({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (selected === null) return;
    const id = selected;
    let live = true;
    fetchOrder(id).then(
      order => {
        if (live) setDetail({ id, value: { status: "ok", value: order.lines } });
      },
      e => {
        if (live) setDetail({ id, value: { status: "error", message: messageOf(e) } });
      },
    );
    return () => {
      live = false;
    };
  }, [selected]);

  const order = list.status === "ok" ? list.value.find(o => o.id === selected) : undefined;
  const statusOf = (o: Order) => (cancelled[o.id] ? "cancelled" : o.status);
  const loaded: Async<Line[]> =
    selected !== null && detail !== null && detail.id === selected ? detail.value : { status: "loading" };
  const shownCancel = cancelError !== null && cancelError.id === selected ? cancelError : null;
  const shownReorder = reorderError !== null && reorderError.id === selected ? reorderError : null;
  const ready = canChange(state);

  const select = (id: number) => {
    if (id === selected) return;
    setSelected(id);
    setCancelError(null);
    setReorderError(null);
  };

  const cancel = (id: number) => {
    setCancelled(c => ({ ...c, [id]: true }));
    cancelOrder(id).then(
      () => setCancelError(null),
      e => {
        setCancelled(c => {
          const next = { ...c };
          delete next[id];
          return next;
        });
        setCancelError({ id, message: messageOf(e) });
      },
    );
  };

  const reorderOrder = (id: number, lines: Line[]) => {
    void store.reorder(id, lines).then(r => {
      if (r.ok) setReorderError(null);
      else setReorderError({ id, message: r.message });
    });
  };

  return (
    <section>
      {list.status === "loading" && <p data-testid="orders">loading orders</p>}
      {list.status === "error" && <p data-testid="orders">orders error: {list.message}</p>}
      {list.status === "ok" && (
        <ul data-testid="orders">
          {list.value.map(o => (
            <li key={o.id}>
              <button data-testid="order" aria-pressed={selected === o.id} onClick={() => select(o.id)}>
                {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o)}`}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div data-testid="order-detail">
        {selected === null ? (
          "select an order"
        ) : (
          <>
            <p>{order ? `order #${selected} · ${statusOf(order)}` : `order #${selected}`}</p>
            {loaded.status === "loading" && <p>loading order</p>}
            {loaded.status === "error" && <p>order error: {loaded.message}</p>}
            {loaded.status === "ok" && (
              <ul>
                {loaded.value.map(l => (
                  <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>
                ))}
              </ul>
            )}
            {shownCancel && <p>cancel error: {shownCancel.message}</p>}
            {shownReorder && <p>reorder error: {shownReorder.message}</p>}
          </>
        )}
      </div>

      {selected !== null && order !== undefined && statusOf(order) === "placed" && (
        <button data-testid="cancel" onClick={() => cancel(order.id)}>
          cancel
        </button>
      )}
      {selected !== null && loaded.status === "ok" && (
        <button data-testid="reorder" disabled={!ready} onClick={() => reorderOrder(selected, loaded.value)}>
          reorder
        </button>
      )}
    </section>
  );
}
