import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import { canChange, type CartRef } from "./App";
import type { detailMachine, ordersMachine } from "./ordersMachine";
import { usd } from "./ShopPage";

export default function OrdersPage({ actor, cart }: { actor: ActorRefFrom<typeof ordersMachine>; cart: CartRef }) {
  const state = useSelector(actor, s => s);
  const { context } = state;
  const rows = context.orders.map(o => (context.cancelling.some(c => c.id === o.id) ? { ...o, status: "cancelled" as const } : o));
  const row = rows.find(o => o.id === context.selected);
  return (
    <section>
      <div data-testid="orders">
        {state.matches("loading") ? <p>loading orders</p> : state.matches("failed") ? <p>orders error: {context.error}</p> : (
          <ul>
            {rows.map(o => (
              <li key={o.id}><button type="button" data-testid="order" onClick={() => actor.send({ type: "select", id: o.id })}>#{o.id} · {o.items} items · {usd(o.total)} · {o.status}</button></li>
            ))}
          </ul>
        )}
      </div>
      <div data-testid="order-detail">
        {row && context.detail ? <Detail key={context.detail.sessionId} actor={context.detail} status={row.status} cart={cart} /> : <p>select an order</p>}
      </div>
    </section>
  );
}

function Detail({ actor, status, cart }: { actor: ActorRefFrom<typeof detailMachine>; status: string; cart: CartRef }) {
  const state = useSelector(actor, s => s);
  const can = useSelector(cart, canChange);
  const { context } = state;
  return (
    <>
      <h2>order #{context.id}</h2>
      <p>{status}</p>
      {state.matches({ lines: "loading" }) ? <p>loading order</p> : state.matches({ lines: "failed" }) ? <p>order error: {context.error}</p> : (
        <>
          <ul>{context.lines.map(l => <li key={l.sku} data-testid="order-line">{l.name} × {l.qty}</li>)}</ul>
          {status === "placed" && <button type="button" data-testid="cancel" onClick={() => actor.send({ type: "cancel" })}>cancel</button>}{" "}
          <button type="button" data-testid="reorder" disabled={!can} onClick={() => actor.send({ type: "reorder" })}>reorder</button>
        </>
      )}
      {context.cancelError && <p>cancel error: {context.cancelError}</p>}
      {context.reorderError && <p>reorder error: {context.reorderError}</p>}
    </>
  );
}
