import { useCart } from "../cart/useCart";
import { usd } from "../messageOf";

export default function CartPage() {
  const { ref, status, ctx, view, canChange } = useCart();

  if (status === "loading") {
    return (
      <main>
        <p>loading cart</p>
      </main>
    );
  }
  if (status === "failed" || view === null) {
    return (
      <main>
        <p>cart error: {ctx.loadError}</p>
        <button data-testid="retry-cart" onClick={() => ref.send({ type: "retry" })}>
          retry
        </button>
      </main>
    );
  }

  const shown = view.server;
  const amount = (text: string) => (view.pending ? "updating…" : text);
  const canPlace = canChange && view.lines.length > 0 && !view.pending;
  const orderStatus =
    ctx.order.status === "placing"
      ? "placing order…"
      : ctx.order.status === "placed"
        ? `order #${ctx.order.id} placed · ${usd(ctx.order.total)}`
        : "";

  return (
    <main>
      {view.lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {view.lines.map((l) => (
            <li key={l.sku}>
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>{" "}
              <button
                data-testid="minus"
                disabled={!canChange}
                onClick={() => ref.send({ type: "adjust", sku: l.sku, name: l.name, price: l.price, by: -1 })}
              >
                minus
              </button>{" "}
              <button
                data-testid="plus"
                disabled={!canChange}
                onClick={() => ref.send({ type: "adjust", sku: l.sku, name: l.name, price: l.price, by: 1 })}
              >
                plus
              </button>{" "}
              <button
                data-testid="remove"
                disabled={!canChange}
                onClick={() => ref.send({ type: "remove", sku: l.sku, name: l.name, price: l.price })}
              >
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <section>
        <p data-testid="subtotal">subtotal {amount(usd(shown.subtotal))}</p>
        {view.promo !== null && (
          <p data-testid="discount">discount {amount(`-${usd(shown.discount)}`)}</p>
        )}
        <p data-testid="delivery">delivery {amount(usd(shown.delivery))}</p>
        <p data-testid="total">total {amount(usd(shown.total))}</p>
      </section>

      <section>
        <p data-testid="promo">
          {view.applying !== null
            ? `applying ${view.applying}…`
            : view.promo !== null
              ? `promo ${view.promo}`
              : "no promo"}
        </p>
        {view.promo !== null && view.applying === null && (
          <button data-testid="remove-promo" disabled={!canChange} onClick={() => ref.send({ type: "removePromo" })}>
            remove promo
          </button>
        )}
        <input
          data-testid="promo-input"
          value={ctx.promoDraft}
          onChange={(e) => ref.send({ type: "promoDraft", value: e.target.value })}
        />{" "}
        <button
          data-testid="apply"
          disabled={!canChange || ctx.promoDraft.trim() === ""}
          onClick={() => ref.send({ type: "applyPromo" })}
        >
          apply
        </button>
        {ctx.promoError !== null && <p data-testid="promo-error">promo error: {ctx.promoError.message}</p>}
      </section>

      <section>
        <button data-testid="place-order" disabled={!canPlace} onClick={() => ref.send({ type: "placeOrder" })}>
          place order
        </button>
        <p data-testid="order-status">{orderStatus}</p>
        {ctx.orderError !== null && <p data-testid="order-error">order error: {ctx.orderError.message}</p>}
      </section>
    </main>
  );
}
