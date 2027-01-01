import { useSelector } from "@xstate/react";
import { type CartRef, cartView } from "./cartMachine";
import { usd } from "./format";

type View = ReturnType<typeof cartView>;

export function CartPage({ cart }: { cart: CartRef }) {
  const view = cartView(useSelector(cart, s => s));

  return (
    <section>
      {view.loaded && <Lines cart={cart} view={view} />}
      {!view.loaded && !view.failed && <p>loading cart</p>}
      {view.failed && (
        <>
          <p role="alert">cart error: {view.loadError}</p>
          <button type="button" data-testid="retry-cart" onClick={() => cart.send({ type: "retry" })}>retry</button>
        </>
      )}

      {view.loaded && <PromoStatus cart={cart} view={view} />}
      <form onSubmit={e => { e.preventDefault(); cart.send({ type: "change", intent: { kind: "applyPromo" } }); }}>
        <input type="text" data-testid="promo-input" aria-label="promo code" autoComplete="off" value={view.promoInput}
          onChange={e => cart.send({ type: "promo.typed", value: e.target.value })} />
        <button type="submit" data-testid="apply" disabled={!view.editable}>apply</button>
      </form>
      {view.promoError && <p role="alert" data-testid="promo-error">promo error: {view.promoError.message}</p>}

      {view.loaded && <Totals view={view} />}
      <button type="button" data-testid="place-order" disabled={!view.canPlaceOrder}
        onClick={() => cart.send({ type: "order.place" })}>
        place order
      </button>
      {view.placing && <p role="status" data-testid="order-status">placing order…</p>}
      {view.placed && (
        <p role="status" data-testid="order-status">{`order #${view.placed.id} placed · ${usd(view.placed.total)}`}</p>
      )}
      {view.orderError !== null && <p role="alert" data-testid="order-error">order error: {view.orderError}</p>}
    </section>
  );
}

function Lines({ cart, view }: { cart: CartRef; view: View }) {
  if (view.lines.length === 0) return <p data-testid="empty">your cart is empty</p>;
  return (
    <ul>
      {view.lines.map(({ sku, name, price, qty }) => (
        <li key={sku}>
          <span data-testid="line">{`${name} × ${qty} · ${usd(price * qty)}`}</span>{" "}
          {(["minus", "plus", "remove"] as const).map(kind => (
            <button key={kind} type="button" data-testid={kind} aria-label={`${kind} ${name}`} disabled={!view.editable}
              onClick={() => cart.send({ type: "change", intent: { kind, sku } })}>
              {{ minus: "−", plus: "+", remove: "remove" }[kind]}
            </button>
          ))}
        </li>
      ))}
    </ul>
  );
}

function PromoStatus({ cart, view: { promo, editable } }: { cart: CartRef; view: View }) {
  return (
    <div>
      <span data-testid="promo">
        {promo.state === "none" ? "no promo" : promo.state === "applying" ? `applying ${promo.code}…` : `promo ${promo.code}`}
      </span>{" "}
      {promo.state === "applied" && (
        <button type="button" data-testid="remove-promo" disabled={!editable}
          onClick={() => cart.send({ type: "change", intent: { kind: "removePromo" } })}>
          remove promo
        </button>
      )}
    </div>
  );
}

function Totals({ view: { amounts, promo, updating } }: { view: View }) {
  const show = (amount: string) => (updating ? "updating…" : amount);
  return (
    <div>
      <p data-testid="subtotal">{`subtotal ${show(usd(amounts.subtotal))}`}</p>
      {promo.state !== "none" && amounts.promo !== null && (
        <p data-testid="discount">{`discount ${show(`-${usd(amounts.discount)}`)}`}</p>
      )}
      <p data-testid="delivery">{`delivery ${show(usd(amounts.delivery))}`}</p>
      <p data-testid="total">{`total ${show(usd(amounts.total))}`}</p>
    </div>
  );
}
