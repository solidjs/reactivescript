import { canChange, shownLines, shownPromo, useCartState, useCartStore, usd } from "./cart";

export function CartPage() {
  const store = useCartStore();
  const state = useCartState();
  const can = canChange(state);
  const lines = shownLines(state);
  const updating = state.changes.length > 0;
  const promo = shownPromo(state);
  const server = state.load.kind === "ready" ? state.load.server : null;
  const canPlace = can && lines.length > 0 && !updating;

  const amount = (cents: number): string => (updating ? "updating…" : usd(cents));

  const promoText =
    promo.kind === "applying" ? `applying ${promo.code}…` : promo.kind === "applied" ? `promo ${promo.code}` : "no promo";

  return (
    <section>
      {state.load.kind === "loading" && <p>loading cart</p>}
      {state.load.kind === "error" && (
        <>
          <p role="alert">{`cart error: ${state.load.message}`}</p>
          <button data-testid="retry-cart" onClick={() => store.retryCart()}>
            retry
          </button>
        </>
      )}

      {server !== null && (
        <>
          {lines.length === 0 ? (
            <p data-testid="empty">your cart is empty</p>
          ) : (
            <ul>
              {lines.map(l => (
                <li key={l.sku}>
                  <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>{" "}
                  <button
                    data-testid="minus"
                    disabled={!can}
                    onClick={() => store.setQuantity(l.sku, l.name, l.price, l.qty - 1)}
                  >
                    −
                  </button>
                  <button
                    data-testid="plus"
                    disabled={!can}
                    onClick={() => store.setQuantity(l.sku, l.name, l.price, l.qty + 1)}
                  >
                    +
                  </button>
                  <button
                    data-testid="remove"
                    disabled={!can}
                    onClick={() => store.setQuantity(l.sku, l.name, l.price, 0)}
                  >
                    remove
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p data-testid="subtotal">{`subtotal ${amount(server.subtotal)}`}</p>
          {server.promo !== null && (
            <p data-testid="discount">{updating ? "discount updating…" : `discount -${usd(server.discount)}`}</p>
          )}
          <p data-testid="delivery">{`delivery ${amount(server.delivery)}`}</p>
          <p data-testid="total">{`total ${amount(server.total)}`}</p>
        </>
      )}

      <div>
        <p data-testid="promo">{promoText}</p>
        {promo.kind === "applied" && (
          <button data-testid="remove-promo" disabled={!can} onClick={() => store.removePromo()}>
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
          disabled={!can || state.promoInput.trim() === ""}
          onClick={() => store.applyPromo()}
        >
          apply
        </button>
        <p data-testid="promo-error" role="alert">
          {state.promoError === null ? "" : `promo error: ${state.promoError}`}
        </p>
      </div>

      <div>
        <button data-testid="place-order" disabled={!canPlace} onClick={() => store.placeOrder()}>
          place order
        </button>
        <p data-testid="order-status">{state.placing ? "placing order…" : (state.orderStatus ?? "")}</p>
        <p data-testid="order-error" role="alert">
          {state.orderError === null ? "" : `order error: ${state.orderError}`}
        </p>
      </div>
    </section>
  );
}
