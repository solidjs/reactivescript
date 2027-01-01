import type { Cart, Line } from "./api.js";

export type Amounts = Pick<Cart, "subtotal" | "discount" | "delivery" | "total">;

/** The cart as the server last answered it. `amounts` is null when the server's numbers for it are not known. */
export type ServerCart = { lines: Line[]; promo: string | null; amounts: Amounts | null };

export type ChangeDraft =
  | { kind: "quantity"; sku: string; name: string; price: number; qty: number }
  | { kind: "applyPromo"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; orderId: number; lines: Line[] };

/** A change the server has not answered yet. */
export type Change = ChangeDraft & { id: number };

export type PromoView = { state: "none" } | { state: "applying"; code: string } | { state: "applied"; code: string };

/** The cart as shown: the server's cart with the unanswered changes on top. */
export type CartView = {
  lines: Line[];
  promo: PromoView;
  /** whether the discount row applies */
  discounted: boolean;
  /** null while the server's numbers for exactly these lines and promo are not known */
  amounts: Amounts | null;
};

export const EMPTY_CART: ServerCart = { lines: [], promo: null, amounts: null };

export function fromServer({ lines, promo, subtotal, discount, delivery, total }: Cart): ServerCart {
  return { lines, promo, amounts: { subtotal, discount, delivery, total } };
}

function withQuantity(lines: Line[], { sku, name, price }: Omit<Line, "qty">, qty: number): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== sku);
  if (lines.some(l => l.sku === sku)) return lines.map(l => (l.sku === sku ? { ...l, qty } : l));
  return [...lines, { sku, name, price, qty }];
}

export function quantityOf(lines: Line[], sku: string): number {
  return lines.find(l => l.sku === sku)?.qty ?? 0;
}

export function countOf(lines: Line[]): number {
  return lines.reduce((n, l) => n + l.qty, 0);
}

/**
 * Each answer holds every change the server has handled so far and none still waiting, so the cart
 * to show is always the latest answer with the waiting changes replayed on it, whatever the order they are answered in.
 */
export function viewCart(server: ServerCart, pending: Change[]): CartView {
  let lines = server.lines;
  let promo: PromoView = server.promo === null ? { state: "none" } : { state: "applied", code: server.promo };
  for (const change of pending) {
    switch (change.kind) {
      case "quantity":
        lines = withQuantity(lines, change, change.qty);
        break;
      case "reorder":
        for (const line of change.lines) lines = withQuantity(lines, line, quantityOf(lines, line.sku) + line.qty);
        break;
      case "applyPromo":
        promo = { state: "applying", code: change.code };
        break;
      case "removePromo":
        promo = { state: "none" };
        break;
    }
  }
  return {
    lines,
    promo,
    discounted: server.promo !== null && promo.state !== "none",
    amounts: pending.length === 0 ? server.amounts : null,
  };
}
