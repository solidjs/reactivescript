import { useState } from "react";
import { useMutation, useMutationState } from "@tanstack/react-query";
import { cartKey, usd, useErrors, useShownCart, type Change } from "./cart";

export default function CartPage() {
  const cart = useShownCart();
  const { promoError } = useErrors();
  const change = useMutation<unknown, Error, Change>({ mutationKey: cartKey });
  const order = useMutation<{ id: number; total: number }, Error, void>({ mutationKey: ["order"] });
  const [code, setCode] = useState("");
  // the last order placed decides what the status line says, whichever page placed it
  const orders = useMutationState({ filters: { mutationKey: ["order"] }, select: m => m.state });
  const last = orders[orders.length - 1];
  const { query, server } = cart;

  if (!server) {
    return (
      <section>
        {query.isError ? (
          <>
            <p>cart error: {query.error.message} <button type="button" data-testid="retry-cart" onClick={() => void query.refetch()}>retry</button></p>
            {query.isFetching && <p>loading cart</p>}
          </>
        ) : (
          <p>loading cart</p>
        )}
      </section>
    );
  }

  const amount = (id: string, label: string, cents: number, sign = "") => (
    <p data-testid={id}>{label} {cart.updating ? "updating…" : `${sign}${usd(cents)}`}</p>
  );

  return (
    <section>
      {cart.lines.length === 0 && <p data-testid="empty">your cart is empty</p>}
      <ul>
        {cart.lines.map(l => (
          <li key={l.sku}>
            <span data-testid="line">{l.name} × {l.qty} · {usd(l.price * l.qty)}</span>{" "}
            <button type="button" data-testid="minus" disabled={!cart.canChange} onClick={() => change.mutate({ kind: "qty", sku: l.sku, name: l.name, price: l.price, qty: l.qty - 1 })}>−</button>{" "}
            <button type="button" data-testid="plus" disabled={!cart.canChange} onClick={() => change.mutate({ kind: "qty", sku: l.sku, name: l.name, price: l.price, qty: l.qty + 1 })}>+</button>{" "}
            <button type="button" data-testid="remove" disabled={!cart.canChange} onClick={() => change.mutate({ kind: "qty", sku: l.sku, name: l.name, price: l.price, qty: 0 })}>remove</button>
          </li>
        ))}
      </ul>
      {amount("subtotal", "subtotal", server.subtotal)}
      {cart.promo !== null && amount("discount", "discount", server.discount, "-")}
      {amount("delivery", "delivery", server.delivery)}
      {amount("total", "total", server.total)}
      <div>
        <p data-testid="promo">{cart.applying ? `applying ${cart.applying}…` : cart.promo ? `promo ${cart.promo}` : "no promo"}</p>
        {cart.promo && !cart.applying && (
          <button type="button" data-testid="remove-promo" disabled={!cart.canChange} onClick={() => change.mutate({ kind: "unpromo" })}>remove promo</button>
        )}
        <input data-testid="promo-input" value={code} onChange={e => setCode(e.target.value)} placeholder="promo code" />{" "}
        <button type="button" data-testid="apply" disabled={!cart.canChange} onClick={() => {
          if (!code) return;
          const c = code;
          change.mutate({ kind: "promo", code: c }, { onSuccess: () => setCode(now => (now === c ? "" : now)) });
        }}>apply</button>
        {promoError && <p data-testid="promo-error">promo error: {promoError}</p>}
      </div>
      <button type="button" data-testid="place-order" disabled={cart.lines.length === 0 || cart.updating || cart.placing} onClick={() => order.mutate()}>place order</button>
      <p data-testid="order-status">
        {last?.status === "pending" ? "placing order…" : last?.status === "success" && last.data ? `order #${(last.data as { id: number }).id} placed · ${usd((last.data as { total: number }).total)}` : ""}
      </p>
      {last?.status === "error" && <p data-testid="order-error">order error: {(last.error as Error).message}</p>}
    </section>
  );
}
