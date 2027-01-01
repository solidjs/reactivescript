import { usd } from "./money";
import { canChangeCart, canPlaceOrder, cartView } from "./shop";
import type { PromoView, Shop, ShopState } from "./shop";

const promoText = (promo: PromoView) =>
  promo.status === "applying" ? `applying ${promo.code}…` : promo.status === "applied" ? `promo ${promo.code}` : "no promo";

export function CartPage({ shop, state }: { shop: Shop; state: ShopState }) {
  if (state.load.status === "loading") return <main>loading cart</main>;
  if (state.load.status === "failed") {
    return (
      <main>
        <span role="alert">cart error: {state.load.message}</span>{" "}
        <button type="button" data-testid="retry-cart" onClick={shop.retryCart}>retry</button>
      </main>
    );
  }

  const { lines, promo, hasDiscount, updating } = cartView(state);
  const { server, placing, placed, promoError, orderError } = state;
  const locked = !canChangeCart(state);
  const amount = (cents: number, sign = "") => (updating ? "updating…" : sign + usd(cents));
  return (
    <main>
      {lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {lines.map(line => (
            <li key={line.sku}>
              <span data-testid="line">{`${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`}</span>
              <button type="button" data-testid="minus" aria-label={`one less ${line.name}`} disabled={locked} onClick={() => shop.step(line, -1)}>−</button>
              <button type="button" data-testid="plus" aria-label={`one more ${line.name}`} disabled={locked} onClick={() => shop.step(line, 1)}>+</button>
              <button type="button" data-testid="remove" aria-label={`remove ${line.name}`} disabled={locked} onClick={() => shop.remove(line)}>remove</button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={event => {
          event.preventDefault();
          shop.applyPromo();
        }}
      >
        <input
          data-testid="promo-input"
          aria-label="promo code"
          autoComplete="off"
          value={state.promoDraft}
          onChange={event => shop.setPromoDraft(event.target.value)}
        />
        <button type="submit" data-testid="apply" disabled={locked}>apply</button>
      </form>
      <p>
        <span data-testid="promo">{promoText(promo)}</span>{" "}
        {promo.status === "applied" && (
          <button type="button" data-testid="remove-promo" disabled={locked} onClick={shop.removePromo}>remove promo</button>
        )}
      </p>
      {promoError && <p data-testid="promo-error" role="alert">{`promo error: ${promoError.message}`}</p>}

      <div>
        <p data-testid="subtotal">{`subtotal ${amount(server.subtotal)}`}</p>
        {hasDiscount && <p data-testid="discount">{`discount ${amount(server.discount, "-")}`}</p>}
        <p data-testid="delivery">{`delivery ${amount(server.delivery)}`}</p>
        <p data-testid="total">{`total ${amount(server.total)}`}</p>
      </div>

      <button type="button" data-testid="place-order" disabled={!canPlaceOrder(state)} onClick={() => void shop.placeOrder()}>
        place order
      </button>
      {(placing || placed) && (
        <p data-testid="order-status" role="status">
          {placed ? `order #${placed.id} placed · ${usd(placed.total)}` : "placing order…"}
        </p>
      )}
      {orderError !== null && <p data-testid="order-error" role="alert">{`order error: ${orderError}`}</p>}
    </main>
  );
}
