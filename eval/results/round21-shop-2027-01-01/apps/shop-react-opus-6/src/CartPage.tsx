import type { ShownCart } from "./cart";
import { usd } from "./format";
import { type Shop, type ShopState, canChangeCart, canPlaceOrder, totalsKnown } from "./store";

export function CartPage({ shop, state, cart }: { shop: Shop; state: ShopState; cart: ShownCart | null }) {
  if (state.cart.status === "failed") {
    return (
      <main>
        <p role="alert">{`cart error: ${state.cart.message}`}</p>
        <button type="button" data-testid="retry-cart" onClick={shop.retryCart}>retry</button>
      </main>
    );
  }
  if (state.cart.status === "loading" || !cart) return <main><p>loading cart</p></main>;

  const { server } = state.cart;
  const { promo } = cart;
  const { errors, lastPlaced } = state;
  const blocked = !canChangeCart(state);
  const known = totalsKnown(state);
  const amount = (cents: number, sign = "") => (known ? `${sign}${usd(cents)}` : "updating…");

  return (
    <main>
      {cart.lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {cart.lines.map(l => (
            <li key={l.sku}>
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>
              <button type="button" data-testid="minus" aria-label={`one less ${l.name}`} disabled={blocked}
                onClick={() => shop.changeLine(l.sku, -1)}>−</button>
              <button type="button" data-testid="plus" aria-label={`one more ${l.name}`} disabled={blocked}
                onClick={() => shop.changeLine(l.sku, 1)}>+</button>
              <button type="button" data-testid="remove" aria-label={`remove ${l.name}`} disabled={blocked}
                onClick={() => shop.removeLine(l.sku)}>remove</button>
            </li>
          ))}
        </ul>
      )}

      <section aria-label="Promo code">
        <form
          onSubmit={e => {
            e.preventDefault();
            shop.applyPromo();
          }}
        >
          <input data-testid="promo-input" type="text" aria-label="promo code" autoComplete="off"
            value={state.promoInput} onChange={e => shop.typePromo(e.target.value)} />
          <button type="submit" data-testid="apply" disabled={blocked}>apply</button>
        </form>
        <span data-testid="promo">
          {promo.status === "none" ? "no promo"
            : promo.status === "applying" ? `applying ${promo.code}…`
            : `promo ${promo.code}`}
        </span>
        {promo.status === "applied" && (
          <button type="button" data-testid="remove-promo" disabled={blocked} onClick={shop.removePromo}>
            remove promo
          </button>
        )}
        {errors.promo && <p role="alert" data-testid="promo-error">{`promo error: ${errors.promo.message}`}</p>}
      </section>

      <section aria-label="Totals">
        <p data-testid="subtotal">{`subtotal ${amount(server.subtotal)}`}</p>
        {cart.discounted && <p data-testid="discount">{`discount ${amount(server.discount, "-")}`}</p>}
        <p data-testid="delivery">{`delivery ${amount(server.delivery)}`}</p>
        <p data-testid="total">{`total ${amount(server.total)}`}</p>
      </section>

      <button type="button" data-testid="place-order" disabled={!canPlaceOrder(state)} onClick={shop.placeOrder}>
        place order
      </button>
      {(state.placing || lastPlaced) && (
        <p role="status" data-testid="order-status">
          {lastPlaced ? `order #${lastPlaced.id} placed · ${usd(lastPlaced.total)}` : "placing order…"}
        </p>
      )}
      {errors.order && <p role="alert" data-testid="order-error">{`order error: ${errors.order.message}`}</p>}
    </main>
  );
}
