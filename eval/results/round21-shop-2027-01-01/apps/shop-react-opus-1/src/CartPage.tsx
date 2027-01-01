import type { Cart } from "./api.js";
import { showCart, usd } from "./cart.js";
import { canChangeCart, canPlaceOrder, isUpdating } from "./store.js";
import type { State, Store } from "./store.js";

type Props = { state: State; store: Store };

export function CartPage({ state, store }: Props) {
  const { cart } = state;
  return (
    <section aria-label="Cart">
      {cart.status === "loading" && <p>loading cart</p>}
      {cart.status === "error" && (
        <>
          <p role="alert">{`cart error: ${cart.message}`}</p>
          <button type="button" data-testid="retry-cart" onClick={store.retryCart}>Retry</button>
        </>
      )}
      {cart.status === "ready" && <LoadedCart state={state} store={store} cart={cart.data} />}
    </section>
  );
}

function LoadedCart({ state, store, cart }: Props & { cart: Cart }) {
  const { lines, promo, applying } = showCart(cart, state.pending);
  const locked = !canChangeCart(state);
  const amount = (cents: number, sign = "") => (isUpdating(state) ? "updating…" : `${sign}${usd(cents)}`);
  return (
    <>
      {lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {lines.map(l => (
            <li key={l.sku}>
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>
              <button type="button" data-testid="minus" aria-label={`One fewer ${l.name}`} disabled={locked} onClick={() => store.step(l.sku, -1)}>−</button>
              <button type="button" data-testid="plus" aria-label={`One more ${l.name}`} disabled={locked} onClick={() => store.step(l.sku, 1)}>+</button>
              <button type="button" data-testid="remove" aria-label={`Remove ${l.name}`} disabled={locked} onClick={() => store.remove(l.sku)}>Remove</button>
            </li>
          ))}
        </ul>
      )}

      <form className="row" onSubmit={e => { e.preventDefault(); store.applyPromo(); }}>
        <input type="text" data-testid="promo-input" aria-label="Promo code" placeholder="Promo code" autoComplete="off" value={state.promoInput} onChange={e => store.typePromo(e.target.value)} />
        <button type="submit" data-testid="apply" disabled={locked}>Apply</button>
      </form>
      <div className="row">
        <span data-testid="promo" role="status">
          {applying !== null ? `applying ${applying}…` : promo !== null ? `promo ${promo}` : "no promo"}
        </span>
        {applying === null && promo !== null && (
          <button type="button" data-testid="remove-promo" aria-label="Remove promo" disabled={locked} onClick={store.removePromo}>Remove</button>
        )}
      </div>
      {state.promoError !== null && <p role="alert" data-testid="promo-error">{`promo error: ${state.promoError}`}</p>}

      <div className="totals">
        <p data-testid="subtotal">{`subtotal ${amount(cart.subtotal)}`}</p>
        {promo !== null && <p data-testid="discount">{`discount ${amount(cart.discount, "-")}`}</p>}
        <p data-testid="delivery">{`delivery ${amount(cart.delivery)}`}</p>
        <p data-testid="total">{`total ${amount(cart.total)}`}</p>
      </div>

      <button type="button" data-testid="place-order" disabled={!canPlaceOrder(state)} onClick={store.placeOrder}>Place order</button>
      {state.placing && <p role="status" data-testid="order-status">placing order…</p>}
      {state.placed && <p role="status" data-testid="order-status">{`order #${state.placed.id} placed · ${usd(state.placed.total)}`}</p>}
      {state.orderError !== null && <p role="alert" data-testid="order-error">{`order error: ${state.orderError}`}</p>}
    </>
  );
}
