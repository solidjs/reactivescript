import { usd } from "./money";
import { canChange, shownCart, useShop } from "./shop";

export function CartPage() {
  const [state, shop] = useShop();
  const cart = shownCart(state);
  if (!cart) {
    return (
      <main>
        {state.cart.status === "failed" ? (
          <div className="row">
            <span role="alert">{`cart error: ${state.cart.message}`}</span>
            <button type="button" data-testid="retry-cart" onClick={shop.retryCart}>retry</button>
          </div>
        ) : <p role="status">loading cart</p>}
      </main>
    );
  }

  const { lines, promo, applying, amounts } = cart;
  const locked = !canChange(state);
  const { placing, placed } = state;
  const amount = (cents: number | undefined, sign = "") => (cents === undefined ? "updating…" : sign + usd(cents));
  return (
    <main>
      {lines.length === 0 ? <p data-testid="empty">your cart is empty</p> : (
        <ul>
          {lines.map(l => (
            <li key={l.sku} className="row">
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>
              <button type="button" data-testid="minus" aria-label={`one less ${l.name}`} disabled={locked}
                onClick={() => shop.setQuantity(l, l.qty - 1)}>−</button>
              <button type="button" data-testid="plus" aria-label={`one more ${l.name}`} disabled={locked}
                onClick={() => shop.setQuantity(l, l.qty + 1)}>+</button>
              <button type="button" data-testid="remove" aria-label={`remove ${l.name}`} disabled={locked}
                onClick={() => shop.setQuantity(l, 0)}>remove</button>
            </li>
          ))}
        </ul>
      )}

      <form className="row" onSubmit={e => { e.preventDefault(); shop.applyPromo(); }}>
        <input type="text" data-testid="promo-input" aria-label="promo code" placeholder="promo code" autoComplete="off"
          value={state.promoInput} onChange={e => shop.typePromo(e.target.value)} />
        <button type="submit" data-testid="apply" disabled={locked}>apply</button>
      </form>
      <div className="row">
        <span data-testid="promo">
          {applying !== null ? `applying ${applying}…` : promo !== null ? `promo ${promo}` : "no promo"}
        </span>
        {applying === null && promo !== null && (
          <button type="button" data-testid="remove-promo" disabled={locked} onClick={shop.removePromo}>remove promo</button>
        )}
      </div>
      {state.promoError !== null && <p data-testid="promo-error" role="alert">{`promo error: ${state.promoError}`}</p>}

      <div>
        <div data-testid="subtotal">{`subtotal ${amount(amounts?.subtotal)}`}</div>
        {promo !== null && <div data-testid="discount">{`discount ${amount(amounts?.discount, "-")}`}</div>}
        <div data-testid="delivery">{`delivery ${amount(amounts?.delivery)}`}</div>
        <div data-testid="total">{`total ${amount(amounts?.total)}`}</div>
      </div>

      <button type="button" data-testid="place-order" disabled={locked || !amounts || lines.length === 0}
        onClick={shop.placeOrder}>place order</button>
      {(placing || placed) && (
        <p data-testid="order-status" role="status">
          {placed ? `order #${placed.id} placed · ${usd(placed.total)}` : "placing order…"}
        </p>
      )}
      {state.orderError !== null && <p data-testid="order-error" role="alert">{`order error: ${state.orderError}`}</p>}
    </main>
  );
}
