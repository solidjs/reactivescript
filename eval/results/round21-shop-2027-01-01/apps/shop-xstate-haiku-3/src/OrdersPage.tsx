import { useActorRef, useSelector } from "@xstate/react";
import { useEffect, useMemo } from "react";
import { viewOf } from "./cart";
import { ChangeError } from "./ChangeError";
import { useCartRef } from "./cartContext";
import { usd } from "./format";
import { ordersMachine } from "./orders";

export default function OrdersPage() {
  const cart = useCartRef();
  const orders = useActorRef(ordersMachine);

  // the cart reports the answers to reorders, which it makes for this page
  useEffect(() => {
    const a = cart.on("reorderAccepted", (e) => orders.send({ type: "reorderAccepted", orderId: e.orderId }));
    const d = cart.on("reorderDeclined", (e) =>
      orders.send({ type: "reorderDeclined", orderId: e.orderId, message: e.message }),
    );
    return () => {
      a.unsubscribe();
      d.unsubscribe();
    };
  }, [cart, orders]);

  const listPhase = useSelector(orders, (s) =>
    s.matches({ list: "loading" }) ? "loading" : s.matches({ list: "failed" }) ? "failed" : "loaded",
  );
  const detail = useSelector(orders, (s) => {
    if (s.matches({ list: { loaded: "idle" } })) return "none";
    if (s.matches({ list: { loaded: { detail: "loading" } } })) return "loading";
    if (s.matches({ list: { loaded: { detail: "failed" } } })) return "failed";
    if (s.matches({ list: { loaded: { detail: "shown" } } })) return "shown";
    return "none";
  });
  const list = useSelector(orders, (s) => s.context.orders);
  const listError = useSelector(orders, (s) => s.context.listError);
  const selectedId = useSelector(orders, (s) => s.context.selectedId);
  const lines = useSelector(orders, (s) => s.context.lines);
  const detailError = useSelector(orders, (s) => s.context.detailError);
  const cancelError = useSelector(orders, (s) => s.context.cancelError);
  const reorderError = useSelector(orders, (s) => s.context.reorderError);
  const cartContext = useSelector(cart, (s) => s.context);
  const view = useMemo(() => viewOf(cartContext), [cartContext]);

  const selected = list?.find((o) => o.id === selectedId) ?? null;
  const shownCancelError = cancelError && cancelError.orderId === selectedId ? cancelError : null;
  const shownReorderError = reorderError && reorderError.orderId === selectedId ? reorderError : null;

  return (
    <main>
      <section data-testid="orders">
        {listPhase === "loading" && "loading orders"}
        {listPhase === "failed" && `orders error: ${listError ?? ""}`}
        {listPhase === "loaded" &&
          list?.map((o) => (
            <button
              key={o.id}
              data-testid="order"
              aria-pressed={o.id === selectedId}
              onClick={() => orders.send({ type: "select", id: o.id })}
            >
              {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`}
            </button>
          ))}
      </section>

      <section data-testid="order-detail">
        {detail === "none" && "select an order"}
        {detail === "loading" && "loading order"}
        {detail === "failed" && `order error: ${detailError ?? ""}`}
        {detail === "shown" && selected && (
          <>
            <p>{`order #${selected.id} · ${selected.status}`}</p>
            <ul>
              {(lines ?? []).map((l) => (
                <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>
              ))}
            </ul>
            {selected.status === "placed" && (
              <button data-testid="cancel" onClick={() => orders.send({ type: "cancel" })}>
                cancel
              </button>
            )}{" "}
            <button
              data-testid="reorder"
              disabled={!view.loaded || view.placing}
              onClick={() =>
                selectedId !== null &&
                lines !== null &&
                cart.send({ type: "reorder", orderId: selectedId, lines })
              }
            >
              reorder
            </button>
            {shownCancelError && <p>{`cancel error: ${shownCancelError.message}`}</p>}
            {shownReorderError && <p>{`reorder error: ${shownReorderError.message}`}</p>}
          </>
        )}
      </section>

      <ChangeError />
    </main>
  );
}
