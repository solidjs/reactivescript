import type { Line } from "./api.js";
import { applyCode, canChangeNow, canPlaceNow, removeCode, retryCart, placeCart, setDraft, setQty, shown, useStore } from "./store";
import type { PromoView } from "./store";
import { usd } from "./money";

const promoText = (p: PromoView): string => {
  switch (p.kind) {
    case "applied": return `promo ${p.code}`;
    case "applying": return `applying ${p.code}…`;
    default: return "no promo";
  }
};

export function CartPage() {
  const s = useStore();
  if (s.load.status === "loading") return <section><p>loading cart</p></section>;
  if (s.load.status === "error") {
    return (
      <section>
        <p>{`cart error: ${s.load.message}`}</p>
        <button type="button" data-testid="retry-cart" onClick={retryCart}>retry</button>
      </section>
    );
  }
  const server = s.server;
  if (!server) return <section><p>loading cart</p></section>;

  const v = shown(s);
  const free = canChangeNow(s);
  const pending = v.pending;
  const totalsVisible = pending || s.totalsKnown;
  const amount = (label: string, cents: number): string =>
    pending ? `${label} updating…` : `${label} ${usd(cents)}`;
  const change = (l: Line, qty: number) => setQty(l.sku, l.name, l.price, qty);

  return (
    <section>
      {v.lines.length === 0 ? (
        <p data-testid="empty">your cart is empty</p>
      ) : (
        <ul>
          {v.lines.map(l => (
            <li key={l.sku}>
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>{" "}
              <button type="button" data-testid="minus" disabled={!free} onClick={() => change(l, l.qty - 1)}>minus</button>{" "}
              <button type="button" data-testid="plus" disabled={!free} onClick={() => change(l, l.qty + 1)}>plus</button>{" "}
              <button type="button" data-testid="remove" disabled={!free} onClick={() => change(l, 0)}>remove</button>
            </li>
          ))}
        </ul>
      )}

      {totalsVisible && (
        <div>
          <p data-testid="subtotal">{amount("subtotal", server.subtotal)}</p>
          {v.promo.kind === "applied" && (
            <p data-testid="discount">{pending ? "discount updating…" : `discount -${usd(server.discount)}`}</p>
          )}
          <p data-testid="delivery">{amount("delivery", server.delivery)}</p>
          <p data-testid="total">{amount("total", server.total)}</p>
        </div>
      )}

      <p data-testid="promo">{promoText(v.promo)}</p>
      {v.promo.kind === "applied" && (
        <button type="button" data-testid="remove-promo" disabled={!free} onClick={removeCode}>remove promo</button>
      )}
      <input data-testid="promo-input" value={s.draft} onChange={e => setDraft(e.target.value)} />
      <button
        type="button"
        data-testid="apply"
        disabled={!free || s.draft.trim() === ""}
        onClick={() => applyCode(s.draft.trim())}
      >
        apply
      </button>
      {s.promoError && <p data-testid="promo-error">{`promo error: ${s.promoError.message}`}</p>}

      <div>
        <button type="button" data-testid="place-order" disabled={!canPlaceNow(s)} onClick={placeCart}>
          place order
        </button>
        <p data-testid="order-status">{s.placing ? "placing order…" : (s.orderStatus ?? "")}</p>
        {s.orderError && <p data-testid="order-error">{`order error: ${s.orderError.message}`}</p>}
      </div>
    </section>
  );
}
