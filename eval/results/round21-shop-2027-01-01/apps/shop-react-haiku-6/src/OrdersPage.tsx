import { useEffect, useState } from "react";
import { cancelOrder, fetchOrder, fetchOrders, type Line, type Order } from "./api";
import { errorMessage, nextSeq, usd, type Load } from "./cart";
import { useCart } from "./CartContext";

type ActionError = { seq: number; orderId: number; kind: "cancel" | "reorder"; message: string };

export function OrdersPage() {
  const cart = useCart();
  const [orders, setOrders] = useState<Load<Order[]>>({ status: "loading" });
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ id: number; load: Load<Line[]> } | null>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);

  useEffect(() => {
    let live = true;
    fetchOrders().then(
      value => { if (live) setOrders({ status: "ok", value }); },
      (e: unknown) => { if (live) setOrders({ status: "error", message: errorMessage(e) }); },
    );
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (selected === null) return;
    const id = selected;
    let live = true;
    fetchOrder(id).then(
      o => { if (live) setDetail({ id, load: { status: "ok", value: o.lines } }); },
      (e: unknown) => { if (live) setDetail({ id, load: { status: "error", message: errorMessage(e) } }); },
    );
    return () => { live = false; };
  }, [selected]);

  const setStatus = (id: number, status: Order["status"]) =>
    setOrders(prev => (prev.status === "ok"
      ? { status: "ok", value: prev.value.map(o => (o.id === id ? { ...o, status } : o)) }
      : prev));

  const select = (id: number) => {
    setSelected(id);
    setActionError(null);
  };

  const cancel = (id: number) => {
    const seq = nextSeq();
    setStatus(id, "cancelled");
    cancelOrder(id).then(
      () => setActionError(prev => (prev && prev.seq < seq ? null : prev)),
      (e: unknown) => {
        setStatus(id, "placed");
        setActionError({ seq, orderId: id, kind: "cancel", message: errorMessage(e) });
      },
    );
  };

  const reorderOrder = async (id: number, lines: Line[]) => {
    const seq = nextSeq();
    const result = await cart.reorder(seq, id, lines);
    setActionError(prev => {
      if (result.ok) return prev && prev.seq < seq ? null : prev;
      return { seq, orderId: id, kind: "reorder", message: result.message };
    });
  };

  const order = selected === null || orders.status !== "ok" ? undefined : orders.value.find(o => o.id === selected);
  const detailLoad: Load<Line[]> = detail !== null && detail.id === selected ? detail.load : { status: "loading" };
  const errorHere = actionError !== null && order !== undefined && actionError.orderId === order.id ? actionError : null;

  return (
    <section>
      <div data-testid="orders">
        {orders.status === "loading" && "loading orders"}
        {orders.status === "error" && `orders error: ${orders.message}`}
        {orders.status === "ok" && (
          <ul>
            {orders.value.map(o => (
              <li key={o.id}>
                <button
                  type="button"
                  data-testid="order"
                  aria-pressed={o.id === selected}
                  onClick={() => select(o.id)}
                >
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="order-detail">
        {order === undefined ? (
          "select an order"
        ) : (
          <>
            <p>{`order #${order.id} · ${order.status}`}</p>
            {detailLoad.status === "loading" && <p>loading order</p>}
            {detailLoad.status === "error" && <p>{`order error: ${detailLoad.message}`}</p>}
            {detailLoad.status === "ok" && (
              <ul>
                {detailLoad.value.map((l, i) => (
                  <li key={`${l.sku}-${i}`} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>
                ))}
              </ul>
            )}
            {order.status === "placed" && (
              <button type="button" data-testid="cancel" onClick={() => cancel(order.id)}>
                cancel
              </button>
            )}
            {detailLoad.status === "ok" && (
              <button
                type="button"
                data-testid="reorder"
                disabled={!cart.canWrite}
                onClick={() => void reorderOrder(order.id, detailLoad.value)}
              >
                reorder
              </button>
            )}
            {errorHere !== null && <p>{`${errorHere.kind} error: ${errorHere.message}`}</p>}
          </>
        )}
      </div>
    </section>
  );
}
