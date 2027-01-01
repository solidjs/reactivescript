import { useCart, usd } from "./cart";

export function CartPage() {
  const { store, state, view } = useCart();
  const load = state.load;

  if (load.status === "idle" || load.status === "loading") return <p>loading cart</p>;
  if (load.status === "error") {
    return (
      <section>
        <p data-testid="cart-error">cart error: {load.message}</p>
        <button data-testid="retry-cart" onClick={() => store.loadCart()}>
          retry
        </button>
      </section>
    );
  }
  if (view === null) return null;

  const locked = state.placing;
  const { server } = view;
  const promoText =
    view.applying !== null ? `applying ${view.applying}…` : view.promo !== null ? `promo ${view.promo}` : "no promo";
  const amount = (label: string, cents: number) => (view.pending ? `${label} updating…` : `${label} ${usd(cents)}`);

  return (
    <section>
      <div>
        {view.lines.length === 0 ? (
          <p data-testid="empty">your cart is empty</p>
        ) : (
          <ul>
            {view.lines.map(l => (
              <li key={l.sku}>
                <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>{" "}
                <button data-testid="minus" disabled={locked} onClick={() => store.setQty(l.sku, l.name, l.price, l.qty - 1)}>
                  −
                </button>
                <button data-testid="plus" disabled={locked} onClick={() => store.setQty(l.sku, l.name, l.price, l.qty + 1)}>
                  +
                </button>
                <button data-testid="remove" disabled={locked} onClick={() => store.setQty(l.sku, l.name, l.price, 0)}>
                  remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <p data-testid="subtotal">{amount("subtotal", server.subtotal)}</p>
        {view.promoApplied && (
          <p data-testid="discount">
            {view.pending ? "discount updating…" : `discount -${usd(server.discount)}`}
          </p>
        )}
        <p data-testid="delivery">{amount("delivery", server.delivery)}</p>
        <p data-testid="total">{amount("total", server.total)}</p>
      </div>

      <p data-testid="promo">{promoText}</p>
      {view.promoApplied && (
        <button data-testid="remove-promo" disabled={locked} onClick={() => store.removeCode()}>
          remove promo
        </button>
      )}
      <input
        data-testid="promo-input"
        value={state.promoInput}
        onChange={e => store.setPromoInput(e.target.value)}
      />
      <button
        data-testid="apply"
        disabled={locked || state.promoInput.trim() === ""}
        onClick={() => store.applyCode(state.promoInput)}
      >
        apply
      </button>
      {state.promoError && <p data-testid="promo-error">promo error: {state.promoError.message}</p>}

      <div>
        <button data-testid="place-order" disabled={locked || view.pending || view.lines.length === 0} onClick={() => store.place()}>
          place order
        </button>
        <p data-testid="order-status">{state.placing ? "placing order…" : (state.orderStatus ?? "")}</p>
        {state.orderError && <p data-testid="order-error">order error: {state.orderError}</p>}
      </div>
    </section>
  );
}
