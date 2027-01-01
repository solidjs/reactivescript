import { usd } from "./format";
import { canChangeCart, canPlaceOrder, useShop, viewCart } from "./shop";
import type { CartView } from "./shop";

function promoText(promo: CartView["promo"]) {
  if (promo.status === "applying") return `applying ${promo.code}…`;
  return promo.status === "applied" ? `promo ${promo.code}` : "no promo";
}

export function CartPage() {
  const { shop, state } = useShop();
  const { cart, order, orderError, promoError } = state;
  const view = viewCart(state);

  if (cart.status === "error") {
    return (
      <main>
        <h1>Cart</h1>
        <div className="row">
          <span role="alert">{`cart error: ${cart.message}`}</span>
          <button type="button" data-testid="retry-cart" onClick={shop.retryCart}>retry</button>
        </div>
      </main>
    );
  }
  if (!view) return <main><h1>Cart</h1><p role="status">loading cart</p></main>;

  const { lines, promo, amounts, hasDiscount } = view;
  const locked = !canChangeCart(state);
  const amount = (key: "subtotal" | "discount" | "delivery" | "total", sign = "") =>
    `${key} ${amounts ? sign + usd(amounts[key]) : "updating…"}`;

  return (
    <main>
      <h1>Cart</h1>
      {lines.length === 0 ? <p data-testid="empty">your cart is empty</p> : (
        <ul>
          {lines.map(l => (
            <li key={l.sku} className="row">
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>
              <button type="button" data-testid="minus" aria-label={`one less ${l.name}`} disabled={locked} onClick={() => shop.step(l, -1)}>−</button>
              <button type="button" data-testid="plus" aria-label={`one more ${l.name}`} disabled={locked} onClick={() => shop.step(l, 1)}>+</button>
              <button type="button" data-testid="remove" aria-label={`remove ${l.name}`} disabled={locked} onClick={() => shop.remove(l)}>remove</button>
            </li>
          ))}
        </ul>
      )}

      <section aria-label="Promo code">
        <div className="row">
          <span data-testid="promo" role="status">{promoText(promo)}</span>
          {promo.status === "applied" && (
            <button type="button" data-testid="remove-promo" disabled={locked} onClick={shop.removePromo}>remove promo</button>
          )}
        </div>
        <form className="row" onSubmit={e => { e.preventDefault(); shop.applyPromo(); }}>
          <input
            data-testid="promo-input"
            aria-label="promo code"
            autoComplete="off"
            value={state.promoInput}
            onChange={e => shop.typePromo(e.target.value)}
          />
          <button type="submit" data-testid="apply" disabled={locked}>apply</button>
        </form>
        {promoError && <p data-testid="promo-error" role="alert">{`promo error: ${promoError.message}`}</p>}
      </section>

      <section aria-label="Totals" aria-busy={!amounts}>
        <p data-testid="subtotal">{amount("subtotal")}</p>
        {hasDiscount && <p data-testid="discount">{amount("discount", "-")}</p>}
        <p data-testid="delivery">{amount("delivery")}</p>
        <p data-testid="total"><strong>{amount("total")}</strong></p>
      </section>

      <button type="button" data-testid="place-order" disabled={!canPlaceOrder(state)} onClick={() => void shop.placeOrder()}>
        place order
      </button>
      {order.status !== "none" && (
        <p data-testid="order-status" role="status">
          {order.status === "placing" ? "placing order…" : `order #${order.id} placed · ${usd(order.total)}`}
        </p>
      )}
      {orderError && <p data-testid="order-error" role="alert">{`order error: ${orderError.message}`}</p>}
    </main>
  );
}
