import { useActorRef, useSelector } from "@xstate/react";
import type { SnapshotFrom } from "xstate";
import type { Aisle, Line, Product } from "./api.js";
import {
  appMachine,
  cartWrites,
  displayStatus,
  isPlacing,
  qtyOf,
  shownLines,
  shownPromo,
  usd,
} from "./machine";
import type { Ctx, Ev } from "./machine";

type Snap = SnapshotFrom<typeof appMachine>;
type Send = (e: Ev) => void;
type Props = { ctx: Ctx; snap: Snap; send: Send };

const AISLES: Aisle[] = ["fruit", "bakery", "dairy"];

const productRow = (p: Product, qty: number) =>
  `${p.name} · ${usd(p.price)} · ${p.stock} left${qty ? ` · in cart: ${qty}` : ""}`;

export default function App() {
  const app = useActorRef(appMachine);
  const snap = useSelector(app, (s) => s);
  const ctx = snap.context;
  const send: Send = (e) => app.send(e);

  const lines = shownLines(ctx.cart, ctx.ops);
  const count = lines.reduce((n, l) => n + l.qty, 0);
  const countText = ctx.cart ? `cart (${count})` : "cart";

  return (
    <div>
      <header>
        <nav>
          <button data-testid="tab-shop" onClick={() => send({ type: "GO_SHOP" })}>
            shop
          </button>
          <button data-testid="tab-cart" onClick={() => send({ type: "GO_CART" })}>
            cart
          </button>
          <button data-testid="tab-orders" onClick={() => send({ type: "GO_ORDERS" })}>
            orders
          </button>
        </nav>
        <span data-testid="cart-count">{countText}</span>
      </header>

      {snap.matches({ view: "shopPage" }) && <ShopPage ctx={ctx} snap={snap} send={send} />}
      {snap.matches({ view: "cartPage" }) && <CartPage ctx={ctx} snap={snap} send={send} />}
      {snap.matches({ view: "ordersPage" }) && <OrdersPage ctx={ctx} snap={snap} send={send} />}
    </div>
  );
}

function ShopPage({ ctx, snap, send }: Props) {
  const lines = shownLines(ctx.cart, ctx.ops);
  const locked = ctx.cart === null || isPlacing(ctx.ops);
  const failed = snap.matches({ view: { shopPage: "failed" } });

  let body;
  if (failed) {
    body = (
      <div>
        {`error: ${ctx.productsError ?? ""}`}{" "}
        <button data-testid="retry" onClick={() => send({ type: "RETRY_PRODUCTS" })}>
          retry
        </button>
      </div>
    );
  } else if (ctx.products === null) {
    body = <div>loading</div>;
  } else {
    body = (
      <ul>
        {ctx.products.map((p) => {
          const qty = qtyOf(lines, p.sku);
          return (
            <li key={p.sku}>
              <span data-testid="product">{productRow(p, qty)}</span>{" "}
              <button
                data-testid="add"
                disabled={locked || qty >= p.stock}
                onClick={() => send({ type: "SET_QTY", sku: p.sku, name: p.name, price: p.price, qty: qty + 1 })}
              >
                add
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <main>
      <div>
        {AISLES.map((a) => (
          <button key={a} data-testid={`aisle-${a}`} onClick={() => send({ type: "SELECT_AISLE", aisle: a })}>
            {a}
          </button>
        ))}
      </div>
      {ctx.changeError && <div data-testid="change-error">{`change error: ${ctx.changeError.message}`}</div>}
      <div data-testid="products">{body}</div>
    </main>
  );
}

function CartPage({ ctx, snap, send }: Props) {
  if (ctx.cart === null) {
    if (snap.matches({ cart: "failed" })) {
      return (
        <main>
          <div>
            {`cart error: ${ctx.cartError ?? ""}`}{" "}
            <button data-testid="retry-cart" onClick={() => send({ type: "RETRY_CART" })}>
              retry
            </button>
          </div>
        </main>
      );
    }
    return <main>loading cart</main>;
  }

  const cart = ctx.cart;
  const lines = shownLines(cart, ctx.ops);
  const promo = shownPromo(cart, ctx.ops);
  const updating = cartWrites(ctx.ops).length > 0;
  const placing = isPlacing(ctx.ops);
  const amount = (n: number) => (updating ? "updating…" : usd(n));
  const canPlace = lines.length > 0 && !updating && !placing;

  return (
    <main>
      {ctx.changeError && <div data-testid="change-error">{`change error: ${ctx.changeError.message}`}</div>}

      {lines.length === 0 ? (
        <div data-testid="empty">your cart is empty</div>
      ) : (
        <ul>
          {lines.map((l) => (
            <li key={l.sku}>
              <span data-testid="line">{`${l.name} × ${l.qty} · ${usd(l.price * l.qty)}`}</span>{" "}
              <button
                data-testid="minus"
                disabled={placing}
                onClick={() => send({ type: "SET_QTY", sku: l.sku, name: l.name, price: l.price, qty: l.qty - 1 })}
              >
                minus
              </button>{" "}
              <button
                data-testid="plus"
                disabled={placing}
                onClick={() => send({ type: "SET_QTY", sku: l.sku, name: l.name, price: l.price, qty: l.qty + 1 })}
              >
                plus
              </button>{" "}
              <button
                data-testid="remove"
                disabled={placing}
                onClick={() => send({ type: "SET_QTY", sku: l.sku, name: l.name, price: l.price, qty: 0 })}
              >
                remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div>
        <div data-testid="subtotal">{`subtotal ${amount(cart.subtotal)}`}</div>
        {cart.promo !== null && (
          <div data-testid="discount">{`discount ${updating ? "updating…" : `-${usd(cart.discount)}`}`}</div>
        )}
        <div data-testid="delivery">{`delivery ${amount(cart.delivery)}`}</div>
        <div data-testid="total">{`total ${amount(cart.total)}`}</div>
      </div>

      <div data-testid="promo">
        {promo.applying !== null
          ? `applying ${promo.applying}…`
          : promo.code !== null
            ? `promo ${promo.code}`
            : "no promo"}
        {promo.code !== null && (
          <button data-testid="remove-promo" disabled={placing} onClick={() => send({ type: "REMOVE_PROMO" })}>
            remove
          </button>
        )}
      </div>
      <div>
        <input
          data-testid="promo-input"
          value={ctx.promoInput}
          onChange={(e) => send({ type: "PROMO_INPUT", value: e.target.value })}
        />
        <button
          data-testid="apply"
          disabled={placing || ctx.promoInput.trim() === ""}
          onClick={() => send({ type: "APPLY_PROMO" })}
        >
          apply
        </button>
      </div>
      {ctx.promoError && <div data-testid="promo-error">{`promo error: ${ctx.promoError.message}`}</div>}

      <div>
        <button data-testid="place-order" disabled={!canPlace} onClick={() => send({ type: "PLACE_ORDER" })}>
          place order
        </button>
        <div data-testid="order-status">{placing ? "placing order…" : (ctx.orderStatus ?? "")}</div>
        {ctx.orderError && <div data-testid="order-error">{`order error: ${ctx.orderError.message}`}</div>}
      </div>
    </main>
  );
}

function OrdersPage({ ctx, snap, send }: Props) {
  const listLoading = snap.matches({ view: { ordersPage: { list: "loading" } } });
  const listFailed = snap.matches({ view: { ordersPage: { list: "failed" } } });
  const detailLoading = snap.matches({ view: { ordersPage: { detail: "loading" } } });
  const detailFailed = snap.matches({ view: { ordersPage: { detail: "failed" } } });
  const cartReady = ctx.cart !== null && !isPlacing(ctx.ops);

  const selected = ctx.orders.find((o) => o.id === ctx.selected);
  const status = selected ? displayStatus(selected, ctx.ops) : null;

  let detail;
  if (ctx.selected === null) {
    detail = "select an order";
  } else if (detailLoading) {
    detail = "loading order";
  } else if (detailFailed) {
    detail = `order error: ${ctx.detailLoadError ?? ""}`;
  } else {
    detail = (
      <div>
        <div>{`order #${ctx.selected}${status ? ` · ${status}` : ""}`}</div>
        <ul>
          {(ctx.detail ?? []).map((l: Line) => (
            <li key={l.sku} data-testid="order-line">
              {`${l.name} × ${l.qty}`}
            </li>
          ))}
        </ul>
        {status === "placed" && (
          <button data-testid="cancel" onClick={() => send({ type: "CANCEL_ORDER" })}>cancel</button>
        )}{" "}
        <button
          data-testid="reorder"
          disabled={!cartReady || ctx.detail === null}
          onClick={() => send({ type: "REORDER", orderId: ctx.selected ?? 0, lines: ctx.detail ?? [] })}
        >
          reorder
        </button>
        {ctx.detailError && (
          <div>{`${ctx.detailError.kind} error: ${ctx.detailError.message}`}</div>
        )}
      </div>
    );
  }

  return (
    <main>
      <div data-testid="orders">
        {listLoading
          ? "loading orders"
          : listFailed
            ? `orders error: ${ctx.ordersError ?? ""}`
            : ctx.orders.map((o) => (
                <div key={o.id} data-testid="order" onClick={() => send({ type: "SELECT_ORDER", id: o.id })}>
                  {`#${o.id} · ${o.items} items · ${usd(o.total)} · ${displayStatus(o, ctx.ops)}`}
                </div>
              ))}
      </div>
      <div data-testid="order-detail">{detail}</div>
    </main>
  );
}
