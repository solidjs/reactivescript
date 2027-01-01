import type { ShownCart } from "./cart.js";
import { usd } from "./money.js";
import { canChangeCart, canPlaceOrder, shownCart } from "./shop.js";
import type { Shop, ShopState } from "./shop.js";

type Props = { shop: Shop; state: ShopState };

export function CartPage({ shop, state }: Props) {
  const cart = shownCart(state);
  return (
    <main>
      <h1>Cart</h1>
      {state.cart.status === "loading" && <p>loading cart</p>}
      {state.cart.status === "error" && (
        <>
          <p role="alert">{`cart error: ${state.cart.message}`}</p>
          <button type="button" data-testid="retry-cart" onClick={shop.retryCart}>retry</button>
        </>
      )}
      {cart && (
        <>
          <Lines shop={shop} state={state} cart={cart} />
          <Totals cart={cart} />
          <Promo shop={shop} state={state} cart={cart} />
          <PlaceOrder shop={shop} state={state} />
        </>
      )}
    </main>
  );
}

function Lines({ shop, state, cart }: Props & { cart: ShownCart }) {
  const locked = !canChangeCart(state);
  if (cart.lines.length === 0) return <p data-testid="empty">your cart is empty</p>;
  return (
    <ul>
      {cart.lines.map(l => (
        <li key={l.sku}>
          <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>{" "}
          <button type="button" data-testid="minus" aria-label={`one ${l.name} fewer`} disabled={locked} onClick={() => shop.takeOne(l)}>−</button>
          <button type="button" data-testid="plus" aria-label={`one ${l.name} more`} disabled={locked} onClick={() => shop.addOne(l)}>+</button>
          <button type="button" data-testid="remove" aria-label={`remove ${l.name}`} disabled={locked} onClick={() => shop.removeLine(l)}>remove</button>
        </li>
      ))}
    </ul>
  );
}

function Totals({ cart: { totals, promo } }: { cart: ShownCart }) {
  return (
    <section aria-label="Totals" aria-busy={totals === null}>
      <p data-testid="subtotal">{`subtotal ${totals ? usd(totals.subtotal) : "updating…"}`}</p>
      {promo !== null && <p data-testid="discount">{`discount ${totals ? `-${usd(totals.discount)}` : "updating…"}`}</p>}
      <p data-testid="delivery">{`delivery ${totals ? usd(totals.delivery) : "updating…"}`}</p>
      <p data-testid="total">{`total ${totals ? usd(totals.total) : "updating…"}`}</p>
    </section>
  );
}

function Promo({ shop, state, cart: { promo, applying } }: Props & { cart: ShownCart }) {
  const locked = !canChangeCart(state);
  return (
    <section aria-label="Promo code">
      <form
        onSubmit={e => {
          e.preventDefault();
          shop.applyPromo();
        }}
      >
        <input
          data-testid="promo-input"
          type="text"
          aria-label="promo code"
          autoComplete="off"
          value={state.promoDraft}
          onChange={e => shop.typePromo(e.target.value)}
        />
        <button type="submit" data-testid="apply" disabled={locked}>apply</button>
      </form>
      <p>
        <span data-testid="promo" role="status">
          {applying !== null ? `applying ${applying}…` : promo !== null ? `promo ${promo}` : "no promo"}
        </span>{" "}
        {applying === null && promo !== null && (
          <button type="button" data-testid="remove-promo" disabled={locked} onClick={shop.removePromo}>remove promo</button>
        )}
      </p>
      {state.promoError && <p data-testid="promo-error" role="alert">{`promo error: ${state.promoError.message}`}</p>}
    </section>
  );
}

function PlaceOrder({ shop, state }: Props) {
  const { order } = state;
  return (
    <section aria-label="Order">
      <button type="button" data-testid="place-order" disabled={!canPlaceOrder(state)} onClick={shop.placeOrder}>place order</button>
      {order.status === "placing" && <p data-testid="order-status" role="status">placing order…</p>}
      {order.status === "placed" && (
        <p data-testid="order-status" role="status">{`order #${order.id} placed · ${usd(order.total)}`}</p>
      )}
      {order.status === "declined" && <p data-testid="order-error" role="alert">{`order error: ${order.message}`}</p>}
    </section>
  );
}
