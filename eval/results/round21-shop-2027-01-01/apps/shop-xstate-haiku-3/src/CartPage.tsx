import { useSelector } from "@xstate/react";
import { useMemo } from "react";
import { viewOf } from "./cart";
import { ChangeError } from "./ChangeError";
import { useCartRef } from "./cartContext";
import { usd } from "./format";

export default function CartPage() {
  const cart = useCartRef();
  const ctx = useSelector(cart, (s) => s.context);
  const view = useMemo(() => viewOf(ctx), [ctx]);
  const busy = !view.loaded || view.placing;
  const appliedCode = view.promo.kind === "applied" ? view.promo.code : null;
  const confirmed = ctx.cart;

  if (!view.loaded) {
    return (
      <main>
        {ctx.loadError !== null ? (
          <>
            <p data-testid="cart-error">{`cart error: ${ctx.loadError}`}</p>
            <button data-testid="retry-cart" onClick={() => cart.send({ type: "retryLoad" })}>
              retry
            </button>
          </>
        ) : (
          <p>loading cart</p>
        )}
      </main>
    );
  }

  const totalsShown = view.lines.length > 0 && confirmed !== null;
  const amount = (value: number) => (view.updating ? "updating…" : usd(value));

  return (
    <main>
      {view.lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {view.lines.map((l) => (
            <li key={l.sku}>
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>{" "}
              <button
                data-testid="minus"
                disabled={busy}
                onClick={() => cart.send({ type: "setQuantity", sku: l.sku, name: l.name, price: l.price, qty: l.qty - 1 })}
              >
                −
              </button>{" "}
              <button
                data-testid="plus"
                disabled={busy}
                onClick={() => cart.send({ type: "setQuantity", sku: l.sku, name: l.name, price: l.price, qty: l.qty + 1 })}
              >
                +
              </button>{" "}
              <button
                data-testid="remove"
                disabled={busy}
                onClick={() => cart.send({ type: "setQuantity", sku: l.sku, name: l.name, price: l.price, qty: 0 })}
              >
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {totalsShown && confirmed && (
        <div>
          <p data-testid="subtotal">{`subtotal ${amount(confirmed.subtotal)}`}</p>
          {view.promo.kind === "applied" && (
            <p data-testid="discount">{`discount -${amount(confirmed.discount)}`}</p>
          )}
          <p data-testid="delivery">{`delivery ${amount(confirmed.delivery)}`}</p>
          <p data-testid="total">{`total ${amount(confirmed.total)}`}</p>
        </div>
      )}

      <div>
        <p data-testid="promo">
          {view.promo.kind === "applying"
            ? `applying ${view.promo.code}…`
            : view.promo.kind === "applied"
              ? `promo ${view.promo.code}`
              : "no promo"}
        </p>
        {appliedCode !== null && (
          <button data-testid="remove-promo" disabled={busy} onClick={() => cart.send({ type: "removePromo" })}>
            remove promo
          </button>
        )}
        <input
          data-testid="promo-input"
          value={ctx.promoInput}
          onChange={(e) => cart.send({ type: "typePromo", value: e.target.value })}
        />{" "}
        <button
          data-testid="apply"
          disabled={busy || ctx.promoInput.trim() === ""}
          onClick={() => cart.send({ type: "applyPromo" })}
        >
          apply
        </button>
        {ctx.promoError && <p data-testid="promo-error">{`promo error: ${ctx.promoError.message}`}</p>}
      </div>

      <div>
        <button
          data-testid="place-order"
          disabled={busy || view.updating || view.lines.length === 0}
          onClick={() => cart.send({ type: "placeOrder" })}
        >
          place order
        </button>
        <p data-testid="order-status">{view.placing ? "placing order…" : (ctx.orderStatus ?? "")}</p>
        {ctx.orderError && <p data-testid="order-error">{`order error: ${ctx.orderError}`}</p>}
      </div>

      <ChangeError />
    </main>
  );
}
