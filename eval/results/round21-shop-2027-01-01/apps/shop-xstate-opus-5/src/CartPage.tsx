import { useSelector } from "@xstate/react";
import { shownLines, shownPromo } from "./cart";
import { canChange, type CartRef } from "./cartMachine";
import { usd } from "./format";

export function CartPage({ cartRef }: { cartRef: CartRef }) {
  const cart = useSelector(cartRef, s => s);
  const { server, pending, loadError, promoInput, promoError, orderError, placed } = cart.context;

  if (cart.matches("loading")) return <p>loading cart</p>;
  if (cart.matches("failed")) {
    return (
      <>
        <p role="alert">{`cart error: ${loadError}`}</p>
        <button type="button" data-testid="retry-cart" onClick={() => cartRef.send({ type: "cart.retry" })}>
          retry
        </button>
      </>
    );
  }

  const lines = shownLines(server, pending);
  const { applied, applying } = shownPromo(server, pending);
  const locked = !canChange(cart);
  const placing = cart.matches({ ready: "placing" });
  // The server's amounts are for its own cart: they hold only while that is the cart on screen.
  const updating = pending.length > 0;
  const amount = (cents: number, sign = "") => (updating ? "updating…" : `${sign}${usd(cents)}`);

  return (
    <section>
      {lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {lines.map(line => (
            <li key={line.sku}>
              <span data-testid="line">{`${line.name} × ${line.qty} · ${usd(line.price * line.qty)}`}</span>{" "}
              <button
                type="button"
                data-testid="minus"
                aria-label={`one less ${line.name}`}
                disabled={locked}
                onClick={() => cartRef.send({ type: "quantity.step", item: line, by: -1 })}
              >
                −
              </button>
              <button
                type="button"
                data-testid="plus"
                aria-label={`one more ${line.name}`}
                disabled={locked}
                onClick={() => cartRef.send({ type: "quantity.step", item: line, by: 1 })}
              >
                +
              </button>
              <button
                type="button"
                data-testid="remove"
                aria-label={`remove ${line.name}`}
                disabled={locked}
                onClick={() => cartRef.send({ type: "line.remove", item: line })}
              >
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={e => {
          e.preventDefault();
          cartRef.send({ type: "promo.apply" });
        }}
      >
        <input
          type="text"
          data-testid="promo-input"
          aria-label="promo code"
          autoComplete="off"
          value={promoInput}
          onChange={e => cartRef.send({ type: "promo.type", text: e.target.value })}
        />
        <button type="submit" data-testid="apply" disabled={locked}>
          apply
        </button>
      </form>
      <div>
        <span data-testid="promo">
          {applying !== null ? `applying ${applying}…` : applied !== null ? `promo ${applied}` : "no promo"}
        </span>{" "}
        {applying === null && applied !== null && (
          <button
            type="button"
            data-testid="remove-promo"
            disabled={locked}
            onClick={() => cartRef.send({ type: "promo.remove" })}
          >
            remove promo
          </button>
        )}
      </div>
      {promoError !== null && <p role="alert" data-testid="promo-error">{`promo error: ${promoError}`}</p>}

      <div>
        <p data-testid="subtotal">{`subtotal ${amount(server.subtotal)}`}</p>
        {applied !== null && <p data-testid="discount">{`discount ${amount(server.discount, "-")}`}</p>}
        <p data-testid="delivery">{`delivery ${amount(server.delivery)}`}</p>
        <p data-testid="total">{`total ${amount(server.total)}`}</p>
      </div>

      <button
        type="button"
        data-testid="place-order"
        disabled={locked || updating || lines.length === 0}
        onClick={() => cartRef.send({ type: "order.place" })}
      >
        place order
      </button>
      {(placing || placed !== null) && (
        <p role="status" data-testid="order-status">
          {placed === null ? "placing order…" : `order #${placed.id} placed · ${usd(placed.total)}`}
        </p>
      )}
      {orderError !== null && <p role="alert" data-testid="order-error">{`order error: ${orderError}`}</p>}
    </section>
  );
}
