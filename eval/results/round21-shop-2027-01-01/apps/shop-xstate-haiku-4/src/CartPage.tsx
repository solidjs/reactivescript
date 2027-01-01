import { useSelector } from "@xstate/react";
import type { Line } from "./api.js";
import { EMPTY_CART, cartStatus, shownCart } from "./cartMachine";
import { useCartRef } from "./cartContext";
import { usd } from "./format";

export function CartPage() {
  const cart = useCartRef();
  const status = useSelector(cart, cartStatus);
  const ctx = useSelector(cart, s => s.context);

  if (status === "loading") return <p data-testid="cart-status">loading cart</p>;
  if (status === "failed") {
    return (
      <section>
        <p data-testid="cart-status">{`cart error: ${ctx.loadError ?? ""}`}</p>
        <button data-testid="retry-cart" onClick={() => cart.send({ type: "retry" })}>
          retry
        </button>
      </section>
    );
  }

  const view = shownCart(ctx);
  const server = ctx.server ?? EMPTY_CART;
  const canChange = status === "ready";
  const canPlace = canChange && view.lines.length > 0 && !view.pending;
  const amount = (cents: number) => (view.pending ? "updating…" : usd(cents));
  const change = (line: Line, change: 1 | -1 | "remove") =>
    cart.send({ type: "change", sku: line.sku, name: line.name, price: line.price, change });

  const promoText =
    view.promo === null ? "no promo" : view.promo.applied ? `promo ${view.promo.code}` : `applying ${view.promo.code}…`;
  const orderText =
    status === "placing"
      ? "placing order…"
      : ctx.order.kind === "placed"
        ? `order #${ctx.order.id} placed · ${usd(ctx.order.total)}`
        : "";

  return (
    <section>
      {view.lines.length === 0 && <p data-testid="empty">your cart is empty</p>}
      <ul>
        {view.lines.map(l => (
          <li key={l.sku}>
            <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>{" "}
            <button data-testid="minus" disabled={!canChange} onClick={() => change(l, -1)}>
              minus
            </button>{" "}
            <button data-testid="plus" disabled={!canChange} onClick={() => change(l, 1)}>
              plus
            </button>{" "}
            <button data-testid="remove" disabled={!canChange} onClick={() => change(l, "remove")}>
              remove
            </button>
          </li>
        ))}
      </ul>

      <div>
        <p data-testid="subtotal">{`subtotal ${amount(server.subtotal)}`}</p>
        {view.promo?.applied && (
          <p data-testid="discount">{`discount ${view.pending ? "updating…" : `-${usd(server.discount)}`}`}</p>
        )}
        <p data-testid="delivery">{`delivery ${amount(server.delivery)}`}</p>
        <p data-testid="total">{`total ${amount(server.total)}`}</p>
      </div>

      <div>
        <p data-testid="promo">{promoText}</p>
        {view.promo?.applied && (
          <button data-testid="remove-promo" disabled={!canChange} onClick={() => cart.send({ type: "removePromo" })}>
            remove promo
          </button>
        )}
        <input
          data-testid="promo-input"
          value={ctx.promoInput}
          onChange={e => cart.send({ type: "promoInput", value: e.target.value })}
        />
        <button
          data-testid="apply"
          disabled={!canChange || ctx.promoInput.trim() === ""}
          onClick={() => cart.send({ type: "applyPromo" })}
        >
          apply
        </button>
        {ctx.promoError && <p data-testid="promo-error">{`promo error: ${ctx.promoError.message}`}</p>}
      </div>

      <div>
        <button data-testid="place-order" disabled={!canPlace} onClick={() => cart.send({ type: "placeOrder" })}>
          place order
        </button>
        <p data-testid="order-status">{orderText}</p>
        {ctx.orderError && <p data-testid="order-error">{`order error: ${ctx.orderError}`}</p>}
      </div>
    </section>
  );
}
