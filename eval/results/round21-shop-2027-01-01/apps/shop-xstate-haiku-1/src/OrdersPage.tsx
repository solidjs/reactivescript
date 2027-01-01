import { useActorRef, useSelector } from "@xstate/react";
import { ordersPageMachine } from "./machines/ordersPage";
import { useApp } from "./context";
import { isCartReady } from "./machines/app";
import { usd } from "./format";

export function OrdersPage() {
  const app = useApp();
  const page = useActorRef(ordersPageMachine);
  const list = useSelector(page, (s) => s.context);
  const listStatus = useSelector(page, (s) =>
    s.matches("loading") ? "loading" : s.matches("failed") ? "failed" : "loaded",
  );
  const detailStatus = useSelector(page, (s) =>
    s.matches({ loaded: "loadingDetail" })
      ? "loading"
      : s.matches({ loaded: "failedDetail" })
        ? "failed"
        : s.matches({ loaded: "loadedDetail" })
          ? "loaded"
          : "none",
  );
  const cart = useSelector(app, (s) => s.context);

  const isCancelled = (id: number) => cart.cancelled.includes(id) || cart.cancelling.includes(id);
  const statusOf = (id: number, status: "placed" | "cancelled") => (isCancelled(id) ? "cancelled" : status);

  const select = (id: number) => {
    if (id === list.selected) return;
    page.send({ type: "SELECT", id });
    app.send({ type: "ORDER_SELECTED", orderId: id });
  };

  const selectedId = list.selected ?? -1;
  const selected = list.orders.find((o) => o.id === list.selected);
  const selectedStatus = selected ? statusOf(selected.id, selected.status) : null;
  const detail = list.detail;
  const shownCancelError = cart.cancelError?.orderId === list.selected ? cart.cancelError : null;
  const shownReorderError = cart.reorderError?.orderId === list.selected ? cart.reorderError : null;

  return (
    <section>
      <div data-testid="orders">
        {listStatus === "loading" && "loading orders"}
        {listStatus === "failed" && `orders error: ${list.error}`}
        {listStatus === "loaded" && (
          <ul>
            {list.orders.map((o) => (
              <li key={o.id}>
                <button data-testid="order" onClick={() => select(o.id)}>
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o.id, o.status)}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="order-detail">
        {list.selected === null && "select an order"}
        {list.selected !== null && (
          <>
            <p>{`order #${list.selected}${selectedStatus ? ` · ${selectedStatus}` : ""}`}</p>
            {detailStatus === "loading" && <p>loading order</p>}
            {detailStatus === "failed" && <p>{`order error: ${list.detailError}`}</p>}
            {detailStatus === "loaded" && detail && (
              <ul>
                {detail.lines.map((l) => (
                  <li key={l.sku}>
                    <span data-testid="order-line">{`${l.name} × ${l.qty}`}</span>
                  </li>
                ))}
              </ul>
            )}
            {selectedStatus === "placed" && (
              <button data-testid="cancel" onClick={() => app.send({ type: "CANCEL", orderId: selectedId })}>
                cancel
              </button>
            )}
            {detailStatus === "loaded" && detail && (
              <button
                data-testid="reorder"
                disabled={!isCartReady(cart)}
                onClick={() => app.send({ type: "REORDER", orderId: detail.id, lines: detail.lines })}
              >
                reorder
              </button>
            )}
            {shownCancelError && <p>{`cancel error: ${shownCancelError.message}`}</p>}
            {shownReorderError && <p>{`reorder error: ${shownReorderError.message}`}</p>}
          </>
        )}
      </div>
    </section>
  );
}
