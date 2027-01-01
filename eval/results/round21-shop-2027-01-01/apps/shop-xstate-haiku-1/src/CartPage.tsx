import { useSelector } from "@xstate/react";
import { useApp } from "./context";
import { amountsUpdating, canPlaceOrder, isCartReady, isPlacing, shownLines, shownPromo } from "./machines/app";
import { usd } from "./format";

export function CartPage() {
  const app = useApp();
  const ctx = useSelector(app, (s) => s.context);
  const cart = ctx.cart;

  if (cart === null) {
    return (
      <section>
        {ctx.cartError === null ? (
          <p>loading cart</p>
        ) : (
          <>
            <p>{`cart error: ${ctx.cartError}`}</p>
            <button data-testid="retry-cart" onClick={() => app.send({ type: "RETRY_CART" })}>
              retry
            </button>
          </>
        )}
      </section>
    );
  }

  const ready = isCartReady(ctx);
  const lines = shownLines(ctx);
  const updating = amountsUpdating(ctx);
  const promo = shownPromo(ctx);
  const amount = (label: string, cents: number) => (updating ? `${label} updating…` : `${label} ${usd(cents)}`);

  return (
    <section>
      {lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {lines.map((l) => (
            <li key={l.sku}>
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>
              <button
                data-testid="minus"
                disabled={!ready}
                onClick={() => app.send({ type: "ADJUST", sku: l.sku, name: l.name, price: l.price, by: -1 })}
              >
                −
              </button>
              <button
                data-testid="plus"
                disabled={!ready}
                onClick={() => app.send({ type: "ADJUST", sku: l.sku, name: l.name, price: l.price, by: 1 })}
              >
                +
              </button>
              <button
                data-testid="remove"
                disabled={!ready}
                onClick={() => app.send({ type: "REMOVE", sku: l.sku, name: l.name, price: l.price })}
              >
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div>
        <p data-testid="subtotal">{amount("subtotal", cart.subtotal)}</p>
        {cart.promo !== null && (
          <p data-testid="discount">{updating ? "discount updating…" : `discount -${usd(cart.discount)}`}</p>
        )}
        <p data-testid="delivery">{amount("delivery", cart.delivery)}</p>
        <p data-testid="total">{amount("total", cart.total)}</p>
      </div>

      <div>
        <p data-testid="promo">
          {promo.kind === "none" && "no promo"}
          {promo.kind === "applying" && `applying ${promo.code}…`}
          {promo.kind === "applied" && `promo ${promo.code}`}
        </p>
        {promo.kind === "applied" && (
          <button data-testid="remove-promo" disabled={!ready} onClick={() => app.send({ type: "REMOVE_PROMO" })}>
            remove promo
          </button>
        )}
        <input
          data-testid="promo-input"
          value={ctx.promoInput}
          onChange={(e) => app.send({ type: "PROMO_INPUT", value: e.target.value })}
        />
        <button
          data-testid="apply"
          disabled={!ready || ctx.promoInput.trim() === ""}
          onClick={() => app.send({ type: "APPLY_PROMO" })}
        >
          apply
        </button>
        {ctx.promoError && <p data-testid="promo-error">{`promo error: ${ctx.promoError.message}`}</p>}
      </div>

      <div>
        <button data-testid="place-order" disabled={!canPlaceOrder(ctx)} onClick={() => app.send({ type: "PLACE_ORDER" })}>
          place order
        </button>
        <p data-testid="order-status">
          {isPlacing(ctx)
            ? "placing order…"
            : ctx.lastOrder
              ? `order #${ctx.lastOrder.id} placed · ${usd(ctx.lastOrder.total)}`
              : ""}
        </p>
        {ctx.orderError && <p data-testid="order-error">{`order error: ${ctx.orderError.message}`}</p>}
      </div>
    </section>
  );
}
