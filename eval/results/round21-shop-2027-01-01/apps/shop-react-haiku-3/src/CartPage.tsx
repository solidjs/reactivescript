import { applyCode, loadCart, placeCart, removeCode, setQty, typePromo, useCart } from "./cart";
import { usd } from "./format";

export function CartPage() {
  const cart = useCart();
  const view = cart.view;
  if (!view) {
    return cart.loadError !== null ? (
      <section>
        <p>{`cart error: ${cart.loadError}`}</p>
        <button data-testid="retry-cart" onClick={loadCart}>
          retry
        </button>
      </section>
    ) : (
      <section>
        <p>loading cart</p>
      </section>
    );
  }
  const base = view.base;
  const amount = (label: string, cents: number) =>
    view.pending ? `${label} updating…` : `${label} ${usd(cents)}`;
  const canPlace = view.lines.length > 0 && !view.pending && !cart.placing;

  return (
    <section>
      {view.lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {view.lines.map(l => (
            <li key={l.sku}>
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>{" "}
              <button data-testid="minus" disabled={cart.locked} onClick={() => setQty(l, l.qty - 1)}>
                −
              </button>
              <button data-testid="plus" disabled={cart.locked} onClick={() => setQty(l, l.qty + 1)}>
                +
              </button>
              <button data-testid="remove" disabled={cart.locked} onClick={() => setQty(l, 0)}>
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div>
        <p data-testid="subtotal">{amount("subtotal", base.subtotal)}</p>
        {view.promo !== null && (
          <p data-testid="discount">
            {view.pending ? "discount updating…" : `discount -${usd(base.discount)}`}
          </p>
        )}
        <p data-testid="delivery">{amount("delivery", base.delivery)}</p>
        <p data-testid="total">{amount("total", base.total)}</p>
      </div>

      <p data-testid="promo">{view.promoText}</p>
      {view.promo !== null && (
        <button data-testid="remove-promo" disabled={cart.locked} onClick={removeCode}>
          remove promo
        </button>
      )}
      <input data-testid="promo-input" value={cart.promoInput} onChange={e => typePromo(e.target.value)} />
      <button data-testid="apply" disabled={cart.locked || cart.promoInput.trim() === ""} onClick={applyCode}>
        apply
      </button>
      {cart.promoError !== null && <p data-testid="promo-error">{`promo error: ${cart.promoError.message}`}</p>}

      <div>
        <button data-testid="place-order" disabled={!canPlace} onClick={placeCart}>
          place order
        </button>
        {cart.orderStatus !== null && <p data-testid="order-status">{cart.orderStatus}</p>}
        {cart.orderError !== null && <p data-testid="order-error">{`order error: ${cart.orderError.message}`}</p>}
      </div>
    </section>
  );
}
