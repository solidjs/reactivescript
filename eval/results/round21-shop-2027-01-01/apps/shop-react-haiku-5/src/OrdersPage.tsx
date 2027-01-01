import { useEffect, useRef, useState } from "react";
import * as api from "./api.js";
import type { Line, Order } from "./api.js";
import { canChange, type CartState, type CartStore } from "./cart";
import { errorMessage, usd, type Loaded } from "./util";

/** the order selected on this page, with what has loaded for it and its errors */
type Detail = {
  token: number;
  id: number;
  lines: Line[] | null;
  loadError: string | null;
  cancelError: string | null;
  reorderError: string | null;
};

type Props = { store: CartStore; state: CartState };

const orderRow = (o: Order): string => `#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`;

export function OrdersPage({ store, state }: Props) {
  const [list, setList] = useState<Loaded<Order[]>>({ kind: "loading" });
  const [detail, setDetail] = useState<Detail | null>(null);
  const tokens = useRef(0);

  useEffect(() => {
    api.fetchOrders().then(
      orders => setList({ kind: "ready", value: orders }),
      e => setList({ kind: "error", message: errorMessage(e) }),
    );
  }, []);

  // a answer for a selection that is no longer shown changes nothing
  const patch = (token: number, change: Partial<Detail>) =>
    setDetail(cur => (cur !== null && cur.token === token ? { ...cur, ...change } : cur));

  const setStatus = (id: number, status: Order["status"]) =>
    setList(cur => (cur.kind === "ready" ? { kind: "ready", value: cur.value.map(o => (o.id === id ? { ...o, status } : o)) } : cur));

  const select = (id: number) => {
    const token = ++tokens.current;
    setDetail({ token, id, lines: null, loadError: null, cancelError: null, reorderError: null });
    api.fetchOrder(id).then(
      order => patch(token, { lines: order.lines }),
      e => patch(token, { loadError: errorMessage(e) }),
    );
  };

  const cancel = (d: Detail) => {
    setStatus(d.id, "cancelled");
    api.cancelOrder(d.id).then(
      () => patch(d.token, { cancelError: null }),
      e => {
        setStatus(d.id, "placed");
        patch(d.token, { cancelError: errorMessage(e) });
      },
    );
  };

  const reorderAgain = (d: Detail, lines: Line[]) => {
    store.reorder(d.id, lines).then(
      () => patch(d.token, { reorderError: null }),
      e => patch(d.token, { reorderError: errorMessage(e) }),
    );
  };

  const selected = detail === null ? undefined : list.kind === "ready" ? list.value.find(o => o.id === detail.id) : undefined;
  const status = selected?.status ?? null;

  return (
    <section>
      <div data-testid="orders">
        {list.kind === "loading" && "loading orders"}
        {list.kind === "error" && `orders error: ${list.message}`}
        {list.kind === "ready" && (
          <ul>
            {list.value.map(o => (
              <li key={o.id}>
                <button data-testid="order" aria-pressed={detail?.id === o.id} onClick={() => select(o.id)}>
                  {orderRow(o)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {detail === null ? (
        <div data-testid="order-detail">select an order</div>
      ) : (
        <div data-testid="order-detail">
          <p>{`order #${detail.id}${status !== null ? ` · ${status}` : ""}`}</p>
          {status === "placed" && (
            <button data-testid="cancel" onClick={() => cancel(detail)}>
              cancel
            </button>
          )}
          {detail.cancelError !== null && <p>{`cancel error: ${detail.cancelError}`}</p>}
          {detail.loadError !== null ? (
            <p>{`order error: ${detail.loadError}`}</p>
          ) : detail.lines === null ? (
            <p>loading order</p>
          ) : (
            <>
              <ul>
                {detail.lines.map(l => (
                  <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>
                ))}
              </ul>
              <button
                data-testid="reorder"
                disabled={!canChange(state)}
                onClick={() => detail.lines !== null && reorderAgain(detail, detail.lines)}
              >
                reorder
              </button>
            </>
          )}
          {detail.reorderError !== null && <p>{`reorder error: ${detail.reorderError}`}</p>}
        </div>
      )}
    </section>
  );
}
