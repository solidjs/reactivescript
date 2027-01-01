import { usd } from "./cart";
import { useCart } from "./CartContext";

export function CartPage() {
  const cart = useCart();
  const { state } = cart;
  const view = cart.shown;

  if (view === null) {
    if (state.loadError === null) return <section><p>loading cart</p></section>;
    return (
      <section>
        <p>{`cart error: ${state.loadError}`}</p>
        <button type="button" data-testid="retry-cart" onClick={() => cart.retry()}>
          retry
        </button>
      </section>
    );
  }

  const { lines, promo, settled, totals } = view;
  const promoText =
    promo.kind === "none" ? "no promo" : promo.kind === "applied" ? `promo ${promo.code}` : `applying ${promo.code}…`;

  return (
    <section>
      {lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {lines.map(l => (
            <li key={l.sku}>
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>{" "}
              <button
                type="button"
                data-testid="minus"
                disabled={!cart.canWrite}
                onClick={() => cart.changeQuantity(l.sku, l.name, l.price, l.qty - 1)}
              >
                −
              </button>{" "}
              <button
                type="button"
                data-testid="plus"
                disabled={!cart.canWrite}
                onClick={() => cart.changeQuantity(l.sku, l.name, l.price, l.qty + 1)}
              >
                +
              </button>{" "}
              <button
                type="button"
                data-testid="remove"
                disabled={!cart.canWrite}
                onClick={() => cart.changeQuantity(l.sku, l.name, l.price, 0)}
              >
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div data-testid="subtotal">{settled ? `subtotal ${usd(totals.subtotal)}` : "subtotal updating…"}</div>
      {promo.kind === "applied" && (
        <div data-testid="discount">{settled ? `discount -${usd(totals.discount)}` : "discount updating…"}</div>
      )}
      <div data-testid="delivery">{settled ? `delivery ${usd(totals.delivery)}` : "delivery updating…"}</div>
      <div data-testid="total">{settled ? `total ${usd(totals.total)}` : "total updating…"}</div>

      <div data-testid="promo">{promoText}</div>
      {promo.kind === "applied" && (
        <button type="button" data-testid="remove-promo" disabled={!cart.canWrite} onClick={() => cart.removePromoCode()}>
          remove promo
        </button>
      )}
      <div>
        <label>
          promo code{" "}
          <input
            data-testid="promo-input"
            value={state.promoInput}
            onChange={e => cart.setPromoInput(e.target.value)}
          />
        </label>{" "}
        <button
          type="button"
          data-testid="apply"
          disabled={!cart.canWrite || state.promoInput.trim() === ""}
          onClick={() => cart.applyPromoCode(state.promoInput)}
        >
          apply
        </button>
      </div>
      {state.promoError !== null && <p data-testid="promo-error">{`promo error: ${state.promoError.message}`}</p>}

      <div>
        <button type="button" data-testid="place-order" disabled={!cart.canPlace} onClick={() => cart.placeOrder()}>
          place order
        </button>
      </div>
      <div data-testid="order-status">{state.placing ? "placing order…" : (state.orderStatus ?? "")}</div>
      {state.orderError !== null && <p data-testid="order-error">{`order error: ${state.orderError.message}`}</p>}
    </section>
  );
}
