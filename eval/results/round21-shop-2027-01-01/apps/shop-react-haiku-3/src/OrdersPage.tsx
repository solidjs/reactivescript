import { useEffect, useRef, useState } from "react";
import { cancelOrder, fetchOrder, fetchOrders } from "./api.js";
import type { Line, Order } from "./api.js";
import { reorderCart, useCart } from "./cart";
import { errorMessage, usd } from "./format";

type Listing = { orders: Order[] } | { error: string };
type Detail = { tick: number; lines: Line[] } | { tick: number; error: string };
type Notice = { tick: number; text: string };
type Selection = { id: number; tick: number };

/** a cancel in the air shows as cancelled */
const statusOf = (o: Order, cancelling: number[]): Order["status"] =>
  o.status === "cancelled" || cancelling.includes(o.id) ? "cancelled" : "placed";

export function OrdersPage() {
  const cart = useCart();
  const [listing, setListing] = useState<Listing | null>(null);
  const [cancelling, setCancelling] = useState<number[]>([]);
  const [sel, setSel] = useState<Selection | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const ticks = useRef(0);

  useEffect(() => {
    let live = true;
    fetchOrders().then(
      orders => {
        if (live) setListing({ orders });
      },
      e => {
        if (live) setListing({ error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!sel) return;
    let live = true;
    const tick = sel.tick;
    fetchOrder(sel.id).then(
      o => {
        if (live) setDetail({ tick, lines: o.lines });
      },
      e => {
        if (live) setDetail({ tick, error: errorMessage(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [sel]);

  const select = (id: number) => {
    if (sel?.id === id) return;
    ticks.current += 1;
    setSel({ id, tick: ticks.current });
    setNotice(null);
  };

  const cancel = (id: number, tick: number) => {
    setNotice(null);
    setCancelling(c => [...c, id]);
    cancelOrder(id).then(
      () => {
        setCancelling(c => c.filter(x => x !== id));
        setListing(l =>
          l && "orders" in l
            ? { orders: l.orders.map(o => (o.id === id ? { ...o, status: "cancelled" as const } : o)) }
            : l,
        );
      },
      e => {
        setCancelling(c => c.filter(x => x !== id));
        setNotice({ tick, text: `cancel error: ${errorMessage(e)}` });
      },
    );
  };

  const reorderOrder = (id: number, lines: Line[], tick: number) => {
    setNotice(null);
    reorderCart(id, lines).then(message => {
      if (message !== null) setNotice({ tick, text: `reorder error: ${message}` });
    });
  };

  const current = sel && detail && detail.tick === sel.tick ? detail : null;
  const selOrder = sel && listing && "orders" in listing ? listing.orders.find(o => o.id === sel.id) : undefined;
  const selStatus = selOrder ? statusOf(selOrder, cancelling) : "placed";
  const shownNotice = notice && sel && notice.tick === sel.tick ? notice.text : null;

  return (
    <section>
      <div data-testid="orders">
        {listing === null ? (
          "loading orders"
        ) : "error" in listing ? (
          `orders error: ${listing.error}`
        ) : (
          <ul>
            {listing.orders.map(o => (
              <li key={o.id}>
                <button
                  data-testid="order"
                  aria-pressed={sel?.id === o.id}
                  onClick={() => select(o.id)}
                >
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o, cancelling)}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="order-detail">
        {!sel ? (
          "select an order"
        ) : (
          <>
            <p>{`order #${sel.id} · ${selStatus}`}</p>
            {!current ? (
              <p>loading order</p>
            ) : "error" in current ? (
              <p>{`order error: ${current.error}`}</p>
            ) : (
              <ul>
                {current.lines.map(l => (
                  <li key={l.sku} data-testid="order-line">
                    {`${l.name} × ${l.qty}`}
                  </li>
                ))}
              </ul>
            )}
            {selStatus === "placed" && (
              <button data-testid="cancel" onClick={() => cancel(sel.id, sel.tick)}>
                cancel
              </button>
            )}
            {current && "lines" in current && (
              <button
                data-testid="reorder"
                disabled={cart.locked}
                onClick={() => reorderOrder(sel.id, current.lines, sel.tick)}
              >
                reorder
              </button>
            )}
            {shownNotice !== null && <p>{shownNotice}</p>}
          </>
        )}
      </div>
    </section>
  );
}
