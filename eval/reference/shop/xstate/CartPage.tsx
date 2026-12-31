import { useState } from "react";
import { useSelector } from "@xstate/react";
import { canChange, type CartRef } from "./App";
import { shown, type Change } from "./cartMachine";
import { usd } from "./ShopPage";

export default function CartPage({ cart }: { cart: CartRef }) {
  const state = useSelector(cart, s => s);
  const [code, setCode] = useState("");
  const { context } = state;
  const server = context.server;
  if (!server) {
    return (
      <section>
        {state.matches({ load: "failed" }) ? (
          <p>cart error: {context.loadError} <button type="button" data-testid="retry-cart" onClick={() => cart.send({ type: "retry" })}>retry</button></p>
        ) : <p>loading cart</p>}
      </section>
    );
  }
  const view = shown(context);
  const can = canChange(state);
  const placing = !state.matches({ order: "idle" });
  const change = (c: Change) => cart.send({ type: "change", change: c });
  const amount = (id: string, label: string, cents: number, sign = "") => <p data-testid={id}>{label} {view.updating ? "updating…" : `${sign}${usd(cents)}`}</p>;
  return (
    <section>
      {view.lines.length === 0 && <p data-testid="empty">your cart is empty</p>}
      <ul>
        {view.lines.map(l => (
          <li key={l.sku}>
            <span data-testid="line">{l.name} × {l.qty} · {usd(l.price * l.qty)}</span>{" "}
            <button type="button" data-testid="minus" disabled={!can} onClick={() => change({ kind: "qty", sku: l.sku, name: l.name, price: l.price, qty: l.qty - 1 })}>−</button>{" "}
            <button type="button" data-testid="plus" disabled={!can} onClick={() => change({ kind: "qty", sku: l.sku, name: l.name, price: l.price, qty: l.qty + 1 })}>+</button>{" "}
            <button type="button" data-testid="remove" disabled={!can} onClick={() => change({ kind: "qty", sku: l.sku, name: l.name, price: l.price, qty: 0 })}>remove</button>
          </li>
        ))}
      </ul>
      {amount("subtotal", "subtotal", server.subtotal)}
      {view.promo !== null && amount("discount", "discount", server.discount, "-")}
      {amount("delivery", "delivery", server.delivery)}
      {amount("total", "total", server.total)}
      <div>
        <p data-testid="promo">{view.applying ? `applying ${view.applying}…` : view.promo ? `promo ${view.promo}` : "no promo"}</p>
        {view.promo && !view.applying && <button type="button" data-testid="remove-promo" disabled={!can} onClick={() => change({ kind: "unpromo" })}>remove promo</button>}
        <PromoInput code={code} setCode={setCode} cart={cart} />{" "}
        <button type="button" data-testid="apply" disabled={!can} onClick={() => { if (code) change({ kind: "promo", code }); }}>apply</button>
        {context.promoError && <p data-testid="promo-error">promo error: {context.promoError}</p>}
      </div>
      <button type="button" data-testid="place-order" disabled={view.lines.length === 0 || view.updating || placing} onClick={() => cart.send({ type: "order" })}>place order</button>
      <p data-testid="order-status">{placing ? "placing order…" : context.placed ? `order #${context.placed.id} placed · ${usd(context.placed.total)}` : ""}</p>
      {context.orderError && <p data-testid="order-error">order error: {context.orderError}</p>}
    </section>
  );
}

// The input empties when the code it holds is the one the server just applied.
function PromoInput({ code, setCode, cart }: { code: string; setCode: (c: string) => void; cart: CartRef }) {
  const applied = useSelector(cart, s => s.context.server?.promo ?? null);
  const [seen, setSeen] = useState(applied);
  if (applied !== seen) {
    setSeen(applied);
    if (applied !== null && applied === code) setCode("");
  }
  return <input data-testid="promo-input" value={code} onChange={e => setCode(e.target.value)} placeholder="promo code" />;
}
