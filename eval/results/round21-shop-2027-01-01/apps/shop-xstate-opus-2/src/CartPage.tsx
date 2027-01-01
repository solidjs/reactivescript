import { AppContext, useCart } from "./AppContext";
import type { Change } from "./cart";
import { usd } from "./format";

export function CartPage() {
  const app = AppContext.useActorRef();
  const state = AppContext.useSelector((snapshot) => snapshot);
  const { cart, shown, canChange, updating } = useCart();
  const { cartError, promoDraft, errors, placed, orderError } = state.context;

  if (state.matches({ cart: "failed" })) {
    return (
      <main>
        <p role="alert">{`cart error: ${cartError}`}</p>
        <button type="button" data-testid="retry-cart" onClick={() => app.send({ type: "cart.retry" })}>
          retry
        </button>
      </main>
    );
  }
  if (!cart || !shown) return <main>loading cart</main>;

  const change = (change: Change) => app.send({ type: "cart.change", change });
  const amount = (cents: number, sign = "") => (updating ? "updating…" : `${sign}${usd(cents)}`);
  const placing = state.matches({ cart: { ready: "placing" } });
  const { lines, promo, applying } = shown;

  return (
    <main>
      {lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {lines.map((line) => (
            <li key={line.sku}>
              <span data-testid="line">{`${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`}</span>{" "}
              <button
                type="button"
                data-testid="minus"
                aria-label={`one less ${line.name}`}
                disabled={!canChange}
                onClick={() => change({ kind: "step", item: line, by: -1 })}
              >
                −
              </button>
              <button
                type="button"
                data-testid="plus"
                aria-label={`one more ${line.name}`}
                disabled={!canChange}
                onClick={() => change({ kind: "step", item: line, by: 1 })}
              >
                +
              </button>
              <button
                type="button"
                data-testid="remove"
                aria-label={`remove ${line.name}`}
                disabled={!canChange}
                onClick={() => change({ kind: "remove", item: line })}
              >
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          change({ kind: "applyPromo", code: promoDraft.trim() });
        }}
      >
        <input
          type="text"
          data-testid="promo-input"
          aria-label="promo code"
          value={promoDraft}
          onChange={(event) => app.send({ type: "promo.type", text: event.target.value })}
        />
        <button type="submit" data-testid="apply" disabled={!canChange}>
          apply
        </button>
      </form>
      <p>
        <span data-testid="promo">
          {applying !== null ? `applying ${applying}…` : promo !== null ? `promo ${promo}` : "no promo"}
        </span>{" "}
        {applying === null && promo !== null && (
          <button type="button" data-testid="remove-promo" disabled={!canChange} onClick={() => change({ kind: "removePromo" })}>
            remove promo
          </button>
        )}
      </p>
      {errors.promo && <p role="alert" data-testid="promo-error">{`promo error: ${errors.promo.message}`}</p>}

      <p data-testid="subtotal">{`subtotal ${amount(cart.subtotal)}`}</p>
      {promo !== null && <p data-testid="discount">{`discount ${amount(cart.discount, "-")}`}</p>}
      <p data-testid="delivery">{`delivery ${amount(cart.delivery)}`}</p>
      <p data-testid="total">{`total ${amount(cart.total)}`}</p>

      <button
        type="button"
        data-testid="place-order"
        disabled={!canChange || updating || lines.length === 0}
        onClick={() => app.send({ type: "order.place" })}
      >
        place order
      </button>
      {(placing || placed) && (
        <p role="status" data-testid="order-status">
          {placed ? `order #${placed.id} placed · ${usd(placed.total)}` : "placing order…"}
        </p>
      )}
      {orderError !== null && <p role="alert" data-testid="order-error">{`order error: ${orderError}`}</p>}
    </main>
  );
}
