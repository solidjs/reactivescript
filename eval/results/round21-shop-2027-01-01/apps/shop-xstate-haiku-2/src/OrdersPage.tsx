import { useEffect } from "react";
import { useMachine } from "@xstate/react";
import { ordersMachine } from "./orders";
import { useCart } from "./useCart";
import { usd } from "./money";

export function OrdersPage() {
  const { ref: cartRef, canChange } = useCart();
  const [snap, send, ordersRef] = useMachine(ordersMachine);
  const { orders, listError, selected, lines, detailError, cancelError, reorderError } = snap.context;
  const selectedOrder = orders.find((o) => o.id === selected);

  // the cart reports each reorder's answer; a decline is shown on this page's selected order
  useEffect(() => {
    const sub = cartRef.on("settled", (e) => {
      if (e.orderId !== null) {
        ordersRef.send({ type: "REORDER_SETTLED", orderId: e.orderId, ok: e.ok, message: e.message });
      }
    });
    return () => sub.unsubscribe();
  }, [cartRef, ordersRef]);

  return (
    <section>
      <div data-testid="orders">
        {snap.matches({ list: "loading" }) && "loading orders"}
        {snap.matches({ list: "failed" }) && `orders error: ${listError}`}
        {snap.matches({ list: "loaded" }) &&
          orders.map((o) => (
            <button key={o.id} data-testid="order" onClick={() => send({ type: "SELECT", id: o.id })}>
              {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
            </button>
          ))}
      </div>

      <section data-testid="order-detail">
        {selected === null && "select an order"}
        {selected !== null && (
          <>
            <p>{`order #${selected} · ${selectedOrder?.status ?? ""}`}</p>
            {snap.matches({ detail: "loading" }) && <p>loading order</p>}
            {snap.matches({ detail: "failed" }) && <p>{`order error: ${detailError}`}</p>}
            {snap.matches({ detail: "loaded" }) &&
              lines.map((l) => <p key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</p>)}
            {selectedOrder?.status === "placed" && (
              <button data-testid="cancel" onClick={() => send({ type: "CANCEL" })}>
                cancel
              </button>
            )}
            {snap.matches({ detail: "loaded" }) && (
              <button
                data-testid="reorder"
                disabled={!canChange}
                onClick={() => cartRef.send({ type: "REORDER", orderId: selected, lines })}
              >
                reorder
              </button>
            )}
            {cancelError && <p>{`cancel error: ${cancelError}`}</p>}
            {reorderError && <p>{`reorder error: ${reorderError}`}</p>}
          </>
        )}
      </section>
    </section>
  );
}
