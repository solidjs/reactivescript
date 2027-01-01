import { useEffect } from "react";
import { useMachine } from "@xstate/react";
import { useCart, useCartRef } from "../cart/useCart";
import { ordersMachine } from "../orders/ordersMachine";
import { usd } from "../messageOf";

export default function OrdersPage() {
  const [state, send] = useMachine(ordersMachine);
  const cartRef = useCartRef();
  const { canChange } = useCart();
  const { orders, listError, selectedId, lines, detailError, cancelError, reorderError } = state.context;

  // The cart reports a declined reorder; it is shown here while this page is open.
  useEffect(() => {
    const subscription = cartRef.on("reorderDeclined", (event) =>
      send({ type: "reorder.declined", orderId: event.orderId, message: event.message }),
    );
    return () => subscription.unsubscribe();
  }, [cartRef, send]);

  const selected = orders.find((o) => o.id === selectedId);
  const loaded = state.matches({ list: { detail: "loaded" } });

  return (
    <main>
      <section data-testid="orders">
        {state.matches("loadingList") && "loading orders"}
        {state.matches("listFailed") && `orders error: ${listError}`}
        {state.matches("list") && (
          <ul>
            {orders.map((o) => (
              <li key={o.id}>
                <button data-testid="order" onClick={() => send({ type: "select", id: o.id })}>
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section data-testid="order-detail">
        {selectedId === null || selected === undefined ? (
          "select an order"
        ) : (
          <>
            <p>{`order #${selected.id} · ${selected.status}`}</p>
            {state.matches({ list: { detail: "loading" } }) && <p>loading order</p>}
            {state.matches({ list: { detail: "failed" } }) && <p>{`order error: ${detailError}`}</p>}
            {loaded && (
              <ul>
                {lines.map((l) => (
                  <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>
                ))}
              </ul>
            )}
            {selected.status === "placed" && (
              <button data-testid="cancel" onClick={() => send({ type: "cancel", id: selected.id })}>
                cancel
              </button>
            )}
            {loaded && (
              <button
                data-testid="reorder"
                disabled={!canChange}
                onClick={() => {
                  send({ type: "reorderRequested" });
                  cartRef.send({ type: "reorder", orderId: selected.id, lines });
                }}
              >
                reorder
              </button>
            )}
            {cancelError !== null && cancelError.orderId === selected.id && (
              <p>{`cancel error: ${cancelError.message}`}</p>
            )}
            {reorderError !== null && reorderError.orderId === selected.id && (
              <p>{`reorder error: ${reorderError.message}`}</p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
