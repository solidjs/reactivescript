import { canChange, type CartState, type CartStore, type View } from "./cart";
import { usd } from "./util";

type Props = { store: CartStore; state: CartState; view: View | null };

export function CartPage({ store, state, view }: Props) {
  const { load } = state;
  if (load.kind === "idle" || load.kind === "loading") return <p>loading cart</p>;
  if (load.kind === "error") {
    return (
      <section>
        <p>{`cart error: ${load.message}`}</p>
        <button data-testid="retry-cart" onClick={store.retryCart}>
          retry
        </button>
      </section>
    );
  }
  if (view === null) return null;

  const ready = canChange(state);
  const t = view.totals;
  const canPlace = ready && t !== null && view.lines.length > 0;
  const promoText =
    view.promo.kind === "applying"
      ? `applying ${view.promo.code}…`
      : view.promo.kind === "applied"
        ? `promo ${view.promo.code}`
        : "no promo";

  return (
    <section>
      {view.lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {view.lines.map(l => (
            <li key={l.sku}>
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>
              <button data-testid="minus" aria-label="minus" disabled={!ready} onClick={() => store.step(l, -1)}>
                −
              </button>
              <button data-testid="plus" aria-label="plus" disabled={!ready} onClick={() => store.step(l, 1)}>
                +
              </button>
              <button data-testid="remove" disabled={!ready} onClick={() => store.remove(l)}>
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div data-testid="subtotal">{t ? `subtotal ${usd(t.subtotal)}` : "subtotal updating…"}</div>
      {view.promo.kind === "applied" && (
        <div data-testid="discount">{t ? `discount -${usd(t.discount)}` : "discount updating…"}</div>
      )}
      <div data-testid="delivery">{t ? `delivery ${usd(t.delivery)}` : "delivery updating…"}</div>
      <div data-testid="total">{t ? `total ${usd(t.total)}` : "total updating…"}</div>

      <p data-testid="promo">{promoText}</p>
      {view.promo.kind === "applied" && (
        <button data-testid="remove-promo" disabled={!ready} onClick={store.removePromo}>
          remove promo
        </button>
      )}
      <input
        data-testid="promo-input"
        value={state.promoInput}
        onChange={e => store.setPromoInput(e.target.value)}
      />
      <button data-testid="apply" disabled={!ready || state.promoInput.trim() === ""} onClick={store.applyPromo}>
        apply
      </button>
      {state.promoError && <p data-testid="promo-error">{`promo error: ${state.promoError.message}`}</p>}

      <button data-testid="place-order" disabled={!canPlace} onClick={store.placeOrder}>
        place order
      </button>
      {state.orderStatus && <p data-testid="order-status">{state.orderStatus}</p>}
      {state.orderError && <p data-testid="order-error">{`order error: ${state.orderError}`}</p>}
    </section>
  );
}
