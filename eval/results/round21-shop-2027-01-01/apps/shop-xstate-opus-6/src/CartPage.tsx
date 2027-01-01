import { useSelector } from "@xstate/react";
import type { ActorRefFrom } from "xstate";
import type { appMachine } from "./appMachine";
import { usd, type ChangeRequest, type ShownCart } from "./cart";

type Props = { app: ActorRefFrom<typeof appMachine>; cart: ShownCart | null };

export function CartPage({ app, cart }: Props) {
  const state = useSelector(app, s => s);
  const { server, pending, loadError, promoError, promoInput, placed, orderError } = state.context;

  if (state.matches({ cart: "failed" })) {
    return (
      <section aria-label="cart">
        <p role="alert">{`cart error: ${loadError}`}</p>
        <button type="button" data-testid="retry-cart" onClick={() => app.send({ type: "cart.retry" })}>
          retry
        </button>
      </section>
    );
  }
  if (!cart) return <section aria-label="cart">loading cart</section>;

  const change = (request: ChangeRequest) => app.send({ type: "cart.change", request });
  const locked = !state.hasTag("editable");
  const placing = state.matches({ cart: "placing" });
  const updating = pending.length > 0 || state.hasTag("unpriced");
  const amount = (cents: number, sign = "") => (updating ? "updating…" : sign + usd(cents));
  const code = promoInput.trim();

  return (
    <section aria-label="cart">
      {cart.lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {cart.lines.map(line => (
            <li key={line.sku}>
              <span data-testid="line">{`${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`}</span>{" "}
              <button
                type="button"
                data-testid="minus"
                aria-label={`one less ${line.name}`}
                disabled={locked}
                onClick={() => change({ kind: "step", line, by: -1 })}
              >
                −
              </button>
              <button
                type="button"
                data-testid="plus"
                aria-label={`one more ${line.name}`}
                disabled={locked}
                onClick={() => change({ kind: "step", line, by: 1 })}
              >
                +
              </button>
              <button
                type="button"
                data-testid="remove"
                aria-label={`remove ${line.name}`}
                disabled={locked}
                onClick={() => change({ kind: "remove", line })}
              >
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={event => {
          event.preventDefault();
          if (code) change({ kind: "applyPromo", code });
        }}
      >
        <input
          type="text"
          data-testid="promo-input"
          aria-label="promo code"
          autoComplete="off"
          value={promoInput}
          onChange={event => app.send({ type: "promo.type", code: event.target.value })}
        />
        <button type="submit" data-testid="apply" disabled={locked || !code}>
          apply
        </button>
      </form>
      <div>
        <span data-testid="promo">
          {cart.applying !== null ? `applying ${cart.applying}…` : cart.promo !== null ? `promo ${cart.promo}` : "no promo"}
        </span>{" "}
        {cart.applying === null && cart.promo !== null && (
          <button type="button" data-testid="remove-promo" disabled={locked} onClick={() => change({ kind: "removePromo" })}>
            remove promo
          </button>
        )}
      </div>
      {promoError && <p role="alert" data-testid="promo-error">{`promo error: ${promoError.message}`}</p>}

      <div>
        <p data-testid="subtotal">{`subtotal ${amount(server.subtotal)}`}</p>
        {cart.promo !== null && <p data-testid="discount">{`discount ${amount(server.discount, "-")}`}</p>}
        <p data-testid="delivery">{`delivery ${amount(server.delivery)}`}</p>
        <p data-testid="total">{`total ${amount(server.total)}`}</p>
      </div>

      <button
        type="button"
        data-testid="place-order"
        disabled={locked || updating || cart.lines.length === 0}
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
    </section>
  );
}
