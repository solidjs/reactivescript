import { usd } from "./cart";
import type { ShownCart } from "./cart";
import type { AppProps } from "./ShopPage";

export function CartPage({ state, send, shown }: AppProps & { shown: ShownCart }) {
  const { cart, changes, amountsKnown, loadError, promoInput, promoError, placedOrder, orderError } = state.context;

  if (state.matches("loading")) return <p>loading cart</p>;
  if (state.matches("failed")) {
    return (
      <section>
        <p role="alert">{`cart error: ${loadError}`}</p>
        <button type="button" data-testid="retry-cart" onClick={() => send({ type: "cart.retry" })}>Try again</button>
      </section>
    );
  }

  const { lines, promo } = shown;
  const canChange = state.matches({ ready: "open" });
  const placing = state.matches({ ready: "placing" });
  const updating = changes.length > 0 || !amountsKnown;
  const amount = (cents: number, sign = "") => (updating ? "updating…" : `${sign}${usd(cents)}`);

  return (
    <section>
      {lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {lines.map(({ sku, name, price, qty }) => (
            <li key={sku}>
              <span data-testid="line">{`${name} × ${qty} · ${usd(price * qty)}`}</span>{" "}
              <button type="button" data-testid="minus" aria-label={`One fewer ${name}`} disabled={!canChange}
                onClick={() => send({ type: "cart.step", sku, by: -1 })}>−</button>
              <button type="button" data-testid="plus" aria-label={`One more ${name}`} disabled={!canChange}
                onClick={() => send({ type: "cart.step", sku, by: 1 })}>+</button>
              <button type="button" data-testid="remove" aria-label={`Remove ${name}`} disabled={!canChange}
                onClick={() => send({ type: "cart.remove", sku })}>Remove</button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={e => { e.preventDefault(); send({ type: "promo.apply" }); }}>
        <input
          type="text"
          data-testid="promo-input"
          aria-label="Promo code"
          autoComplete="off"
          value={promoInput}
          onChange={e => send({ type: "promo.type", value: e.target.value })}
        />
        <button type="submit" data-testid="apply" disabled={!canChange}>Apply</button>
      </form>
      <p>
        <span data-testid="promo">
          {promo.status === "none" ? "no promo" : promo.status === "applying" ? `applying ${promo.code}…` : `promo ${promo.code}`}
        </span>{" "}
        {promo.status === "applied" && (
          <button type="button" data-testid="remove-promo" disabled={!canChange} onClick={() => send({ type: "promo.remove" })}>
            Remove promo
          </button>
        )}
      </p>
      {promoError && <p role="alert" data-testid="promo-error">{`promo error: ${promoError.message}`}</p>}

      <div>
        <p data-testid="subtotal">{`subtotal ${amount(cart.subtotal)}`}</p>
        {cart.promo !== null && promo.status !== "none" && (
          <p data-testid="discount">{`discount ${amount(cart.discount, "-")}`}</p>
        )}
        <p data-testid="delivery">{`delivery ${amount(cart.delivery)}`}</p>
        <p data-testid="total">{`total ${amount(cart.total)}`}</p>
      </div>

      <button type="button" data-testid="place-order" disabled={!canChange || updating || lines.length === 0}
        onClick={() => send({ type: "order.place" })}>
        Place order
      </button>
      {(placing || placedOrder) && (
        <p role="status" data-testid="order-status">
          {placedOrder ? `order #${placedOrder.id} placed · ${usd(placedOrder.total)}` : "placing order…"}
        </p>
      )}
      {orderError !== null && <p role="alert" data-testid="order-error">{`order error: ${orderError}`}</p>}
    </section>
  );
}
