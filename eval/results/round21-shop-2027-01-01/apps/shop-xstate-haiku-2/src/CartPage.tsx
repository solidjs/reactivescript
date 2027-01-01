import { shownCart } from "./cart";
import { useCart } from "./useCart";
import { usd } from "./money";

export function CartPage() {
  const { ref, status, ctx, canChange } = useCart();

  if (status === "loading") return <p>loading cart</p>;
  if (status === "failed") {
    return (
      <section>
        <p>cart error: {ctx.loadError}</p>
        <button data-testid="retry-cart" onClick={() => ref.send({ type: "RETRY" })}>
          retry
        </button>
      </section>
    );
  }
  const shown = shownCart(ctx);
  if (!shown) return null;
  const { base } = shown;
  const amount = (label: string, cents: number) => (shown.updating ? `${label} updating…` : `${label} ${usd(cents)}`);

  return (
    <section>
      {shown.lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        shown.lines.map((l) => (
          <div key={l.sku}>
            <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>
            <button data-testid="minus" disabled={!canChange} onClick={() => ref.send({ type: "ADJUST", line: l, by: -1 })}>
              −
            </button>
            <button data-testid="plus" disabled={!canChange} onClick={() => ref.send({ type: "ADJUST", line: l, by: 1 })}>
              +
            </button>
            <button data-testid="remove" disabled={!canChange} onClick={() => ref.send({ type: "REMOVE", line: l })}>
              remove
            </button>
          </div>
        ))
      )}

      <div>
        <p data-testid="subtotal">{amount("subtotal", base.subtotal)}</p>
        {shown.showDiscount && (
          <p data-testid="discount">{shown.updating ? "discount updating…" : `discount -${usd(base.discount)}`}</p>
        )}
        <p data-testid="delivery">{amount("delivery", base.delivery)}</p>
        <p data-testid="total">{amount("total", base.total)}</p>
      </div>

      <p data-testid="promo">{shown.promoText}</p>
      {shown.promoApplied && (
        <button data-testid="remove-promo" disabled={!canChange} onClick={() => ref.send({ type: "REMOVE_PROMO" })}>
          remove promo
        </button>
      )}
      <div>
        <input
          data-testid="promo-input"
          value={ctx.promoDraft}
          onChange={(e) => ref.send({ type: "PROMO_DRAFT", value: e.target.value })}
        />
        <button data-testid="apply" disabled={!canChange || ctx.promoDraft.trim() === ""} onClick={() => ref.send({ type: "APPLY_PROMO" })}>
          apply
        </button>
      </div>
      {ctx.promoError && <p data-testid="promo-error">promo error: {ctx.promoError.message}</p>}

      <button
        data-testid="place-order"
        disabled={!canChange || shown.lines.length === 0 || shown.updating}
        onClick={() => ref.send({ type: "PLACE_ORDER" })}
      >
        place order
      </button>
      <p data-testid="order-status">
        {status === "placing"
          ? "placing order…"
          : ctx.lastOrder
            ? `order #${ctx.lastOrder.id} placed · ${usd(ctx.lastOrder.total)}`
            : ""}
      </p>
      {ctx.orderError && <p data-testid="order-error">order error: {ctx.orderError}</p>}
    </section>
  );
}
