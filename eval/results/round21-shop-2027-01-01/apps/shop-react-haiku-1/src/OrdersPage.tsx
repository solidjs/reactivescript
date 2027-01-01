import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { cancelOrder, fetchOrder, fetchOrders } from "./api.js";
import type { Line, Order } from "./api.js";
import { canChangeNow, errorText, reorderLines, tick, useStore } from "./store";
import { usd } from "./money";

type Flag = { id: number; message: string; at: number };
type Detail = { id: number; lines?: Line[]; message?: string };

export function OrdersPage() {
  const s = useStore();
  const [list, setList] = useState<{ orders: Order[] } | { message: string } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [cancelled, setCancelled] = useState<Record<number, true>>({});
  const [cancelError, setCancelError] = useState<Flag | null>(null);
  const [reorderError, setReorderError] = useState<Flag | null>(null);

  useEffect(() => {
    let live = true;
    fetchOrders().then(
      orders => { if (live) setList({ orders }); },
      e => { if (live) setList({ message: errorText(e) }); },
    );
    return () => { live = false; };
  }, []);

  const orders = list && "orders" in list ? list.orders : [];
  const statusOf = (o: Order): Order["status"] => (cancelled[o.id] ? "cancelled" : o.status);
  const selectedOrder = selected === null ? undefined : orders.find(o => o.id === selected);
  const free = canChangeNow(s);

  const select = (id: number) => {
    setSelected(id);
    setDetail({ id });
    setCancelError(null);
    setReorderError(null);
    fetchOrder(id).then(
      o => setDetail(d => (d && d.id === id ? { id, lines: o.lines } : d)),
      e => setDetail(d => (d && d.id === id ? { id, message: errorText(e) } : d)),
    );
  };

  const cancel = (id: number) => {
    const madeAt = tick();
    setCancelled(c => ({ ...c, [id]: true }));
    cancelOrder(id).then(
      () => setCancelError(ce => (ce && ce.at < madeAt ? null : ce)),
      e => {
        setCancelled(c => { const next = { ...c }; delete next[id]; return next; });
        setCancelError({ id, message: errorText(e), at: tick() });
      },
    );
  };

  const reorderAgain = (id: number, lines: Line[]) => {
    const madeAt = tick();
    reorderLines(id, lines).then(
      () => setReorderError(re => (re && re.at < madeAt ? null : re)),
      e => setReorderError({ id, message: errorText(e), at: tick() }),
    );
  };

  let listBody: ReactNode;
  if (list === null) {
    listBody = "loading orders";
  } else if ("message" in list) {
    listBody = `orders error: ${list.message}`;
  } else {
    listBody = (
      <ul>
        {list.orders.map(o => (
          <li key={o.id}>
            <button type="button" data-testid="order" onClick={() => select(o.id)}>
              {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o)}`}
            </button>
          </li>
        ))}
      </ul>
    );
  }

  let detailBody: ReactNode = "select an order";
  if (selectedOrder && detail && detail.id === selectedOrder.id) {
    const status = statusOf(selectedOrder);
    detailBody = (
      <>
        <p>{`order #${selectedOrder.id} · ${status}`}</p>
        {detail.message !== undefined ? (
          <p>{`order error: ${detail.message}`}</p>
        ) : detail.lines === undefined ? (
          <p>loading order</p>
        ) : (
          <ul>
            {detail.lines.map((l, i) => (
              <li key={`${l.sku}-${i}`} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>
            ))}
          </ul>
        )}
        {status === "placed" && (
          <button type="button" data-testid="cancel" onClick={() => cancel(selectedOrder.id)}>cancel order</button>
        )}
        {detail.lines && (
          <button
            type="button"
            data-testid="reorder"
            disabled={!free}
            onClick={() => reorderAgain(selectedOrder.id, detail.lines ?? [])}
          >
            reorder
          </button>
        )}
        {cancelError && cancelError.id === selectedOrder.id && (
          <p>{`cancel error: ${cancelError.message}`}</p>
        )}
        {reorderError && reorderError.id === selectedOrder.id && (
          <p>{`reorder error: ${reorderError.message}`}</p>
        )}
      </>
    );
  }

  return (
    <section>
      <div data-testid="orders">{listBody}</div>
      <div data-testid="order-detail">{detailBody}</div>
    </section>
  );
}
