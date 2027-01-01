import type { AppSend } from "./appMachine";
import type { CartView, PromoView } from "./cart";
import { usd } from "./format";

function promoText(promo: PromoView): string {
  switch (promo.state) {
    case "none":
      return "no promo";
    case "applying":
      return `applying ${promo.code}…`;
    case "applied":
      return `promo ${promo.code}`;
  }
}

type Props = {
  cart: CartView;
  canChange: boolean;
  canPlace: boolean;
  placing: boolean;
  placed: { id: number; total: number } | null;
  orderError: string | null;
  promoInput: string;
  promoError: string | null;
  send: AppSend;
};

export function CartPage(props: Props) {
  const { cart, canChange, canPlace, placing, placed, orderError, promoInput, promoError, send } = props;
  const { lines, promo, amounts, discounted } = cart;

  return (
    <>
      {lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {lines.map(({ sku, name, qty, price }) => (
            <li key={sku}>
              <span data-testid="line">{`${name} × ${qty} · ${usd(price * qty)}`}</span>{" "}
              <button
                type="button"
                data-testid="minus"
                aria-label={`one less ${name}`}
                disabled={!canChange}
                onClick={() => send({ type: "cart.step", sku, by: -1 })}
              >
                −
              </button>
              <button
                type="button"
                data-testid="plus"
                aria-label={`one more ${name}`}
                disabled={!canChange}
                onClick={() => send({ type: "cart.step", sku, by: 1 })}
              >
                +
              </button>
              <button
                type="button"
                data-testid="remove"
                aria-label={`remove ${name}`}
                disabled={!canChange}
                onClick={() => send({ type: "cart.remove", sku })}
              >
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div>
        <p data-testid="subtotal">{`subtotal ${amounts ? usd(amounts.subtotal) : "updating…"}`}</p>
        {discounted && (
          <p data-testid="discount">{`discount ${amounts ? `-${usd(amounts.discount)}` : "updating…"}`}</p>
        )}
        <p data-testid="delivery">{`delivery ${amounts ? usd(amounts.delivery) : "updating…"}`}</p>
        <p data-testid="total">{`total ${amounts ? usd(amounts.total) : "updating…"}`}</p>
      </div>

      <form
        onSubmit={e => {
          e.preventDefault();
          send({ type: "promo.apply" });
        }}
      >
        <input
          type="text"
          data-testid="promo-input"
          aria-label="promo code"
          value={promoInput}
          onChange={e => send({ type: "promo.type", text: e.target.value })}
        />
        <button type="submit" data-testid="apply" disabled={!canChange}>
          apply
        </button>
      </form>
      <p>
        <span data-testid="promo">{promoText(promo)}</span>{" "}
        {promo.state === "applied" && (
          <button
            type="button"
            data-testid="remove-promo"
            disabled={!canChange}
            onClick={() => send({ type: "promo.remove" })}
          >
            remove promo
          </button>
        )}
      </p>
      {promoError !== null && <p role="alert" data-testid="promo-error">{`promo error: ${promoError}`}</p>}

      <button type="button" data-testid="place-order" disabled={!canPlace} onClick={() => send({ type: "order.place" })}>
        place order
      </button>
      {(placing || placed) && (
        <p role="status" data-testid="order-status">
          {placed ? `order #${placed.id} placed · ${usd(placed.total)}` : "placing order…"}
        </p>
      )}
      {orderError !== null && <p role="alert" data-testid="order-error">{`order error: ${orderError}`}</p>}
    </>
  );
}
