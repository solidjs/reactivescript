import { useActorRef, useSelector } from "@xstate/react";
import { useEffect } from "react";
import { useCartRef } from "./cartContext";
import { cartStatus } from "./cartMachine";
import { detailOf, listOf, ordersMachine } from "./ordersMachine";
import { usd } from "./format";

export function OrdersPage() {
  const cart = useCartRef();
  const orders = useActorRef(ordersMachine);
  const ctx = useSelector(orders, s => s.context);
  const list = useSelector(orders, listOf);
  const detail = useSelector(orders, detailOf);
  const cartState = useSelector(cart, cartStatus);
  const canChange = cartState === "ready";

  // a reorder answered by the cart comes back to this page's selection
  useEffect(() => {
    const sub = cart.on("reorderAnswered", e =>
      orders.send({ type: "reorderAnswered", orderId: e.orderId, error: e.error }),
    );
    return () => sub.unsubscribe();
  }, [cart, orders]);

  const selected = ctx.orders.find(o => o.id === ctx.selected);
  const loaded = detail === "loaded" ? ctx.detail : null;

  return (
    <section>
      <div data-testid="orders">
        {list === "loading" && "loading orders"}
        {list === "failed" && `orders error: ${ctx.listError ?? ""}`}
        {list === "loaded" && (
          <ul>
            {ctx.orders.map(o => {
              const text = `#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`;
              return (
                <li key={o.id}>
                  <button
                    data-testid="order"
                    aria-pressed={o.id === ctx.selected}
                    onClick={() => orders.send({ type: "select", id: o.id })}
                  >
                    {text}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <section data-testid="order-detail">
        {ctx.selected === null && "select an order"}
        {ctx.selected !== null && (
          <>
            <p>{`order #${ctx.selected}${selected ? ` · ${selected.status}` : ""}`}</p>
            {detail === "loading" && "loading order"}
            {detail === "failed" && `order error: ${ctx.detailError ?? ""}`}
            {loaded && (
              <ul>
                {loaded.lines.map(l => (
                  <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>
                ))}
              </ul>
            )}
            {selected?.status === "placed" && (
              <button data-testid="cancel" onClick={() => orders.send({ type: "cancel", id: selected.id })}>
                cancel
              </button>
            )}
            {loaded && (
              <button
                data-testid="reorder"
                disabled={!canChange}
                onClick={() => cart.send({ type: "reorder", orderId: loaded.id, lines: loaded.lines })}
              >
                reorder
              </button>
            )}
            {ctx.cancelError && <p data-testid="cancel-error">{`cancel error: ${ctx.cancelError}`}</p>}
            {ctx.reorderError && <p data-testid="reorder-error">{`reorder error: ${ctx.reorderError}`}</p>}
          </>
        )}
      </section>
    </section>
  );
}
