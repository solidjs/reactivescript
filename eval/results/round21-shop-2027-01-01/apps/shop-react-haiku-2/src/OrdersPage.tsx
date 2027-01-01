import { useEffect, useState } from "react";
import { cancelOrder, fetchOrder, fetchOrders, type Line, type Order } from "./api.js";
import { canChange, errorText, useCartState, useCartStore, usd } from "./cart";

type ListResult = { ok: true; orders: Order[] } | { ok: false; message: string };
type Detail = { id: number; ok: true; lines: Line[] } | { id: number; ok: false; message: string };
type Ui = {
  selected: number | null;
  /** cancels sent and not answered yet */
  cancelling: number[];
  /** cancels the server accepted */
  cancelled: number[];
  /** a cancel or reorder error, shown only beside the order it is about */
  error: { id: number; text: string } | null;
};

const START_UI: Ui = { selected: null, cancelling: [], cancelled: [], error: null };

export function OrdersPage() {
  const store = useCartStore();
  const cart = useCartState();
  const [list, setList] = useState<ListResult | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [ui, setUi] = useState<Ui>(START_UI);
  const selected = ui.selected;

  useEffect(() => {
    let alive = true;
    fetchOrders().then(
      orders => {
        if (alive) setList({ ok: true, orders });
      },
      (e: unknown) => {
        if (alive) setList({ ok: false, message: errorText(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (selected === null) return;
    let alive = true;
    fetchOrder(selected).then(
      o => {
        if (alive) setDetail({ id: selected, ok: true, lines: o.lines });
      },
      (e: unknown) => {
        if (alive) setDetail({ id: selected, ok: false, message: errorText(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [selected]);

  const can = canChange(cart);
  const statusOf = (o: Order): Order["status"] =>
    ui.cancelled.includes(o.id) || ui.cancelling.includes(o.id) ? "cancelled" : o.status;
  const chosen = list !== null && list.ok ? list.orders.find(o => o.id === selected) : undefined;
  const shown = detail !== null && detail.id === selected ? detail : null;
  const loadedLines = shown !== null && shown.ok ? shown.lines : null;
  const error = ui.error !== null && ui.error.id === selected ? ui.error.text : null;

  function select(id: number) {
    setUi(u => (u.selected === id ? u : { ...u, selected: id, error: null }));
  }

  function cancel(id: number) {
    setUi(u => ({ ...u, cancelling: [...u.cancelling, id], error: null }));
    cancelOrder(id).then(
      () =>
        setUi(u => ({
          ...u,
          cancelling: u.cancelling.filter(x => x !== id),
          cancelled: [...u.cancelled, id],
        })),
      (e: unknown) =>
        setUi(u => ({
          ...u,
          cancelling: u.cancelling.filter(x => x !== id),
          error: u.selected === id ? { id, text: `cancel error: ${errorText(e)}` } : u.error,
        })),
    );
  }

  function reorderOrder(id: number, lines: Line[]) {
    setUi(u => ({ ...u, error: null }));
    void store.reorder(id, lines).then(message => {
      if (message !== null) {
        setUi(u => (u.selected === id ? { ...u, error: { id, text: `reorder error: ${message}` } } : u));
      }
    });
  }

  return (
    <section>
      <div data-testid="orders">
        {list === null ? (
          "loading orders"
        ) : !list.ok ? (
          `orders error: ${list.message}`
        ) : (
          <ul>
            {list.orders.map(o => (
              <li key={o.id}>
                <button data-testid="order" aria-pressed={o.id === selected} onClick={() => select(o.id)}>
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o)}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="order-detail">
        {selected === null ? (
          "select an order"
        ) : (
          <>
            <p>{`order #${selected} · ${chosen !== undefined ? statusOf(chosen) : ""}`}</p>
            {shown === null ? (
              <p>loading order</p>
            ) : !shown.ok ? (
              <p>{`order error: ${shown.message}`}</p>
            ) : (
              <>
                <ul>
                  {shown.lines.map(l => (
                    <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>
                  ))}
                </ul>
                {chosen !== undefined && statusOf(chosen) === "placed" && (
                  <button data-testid="cancel" onClick={() => cancel(selected)}>
                    cancel
                  </button>
                )}
                <button
                  data-testid="reorder"
                  disabled={!can}
                  onClick={() => loadedLines !== null && reorderOrder(selected, loadedLines)}
                >
                  reorder
                </button>
              </>
            )}
            {error !== null && <p role="alert">{error}</p>}
          </>
        )}
      </div>
    </section>
  );
}
