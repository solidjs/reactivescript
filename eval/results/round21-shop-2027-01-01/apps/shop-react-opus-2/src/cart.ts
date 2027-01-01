import type { Cart, Line } from "./api.js";

/** A change sent to the server and not answered yet. Ids grow in the order the changes were made. */
export type Change = { id: number } & (
  | { kind: "quantity"; sku: string; name: string; price: number; qty: number }
  | { kind: "apply"; code: string }
  | { kind: "remove" }
  | { kind: "reorder"; orderId: number; lines: Line[] }
);

/** The cart as shown: the server's last answer with the unanswered changes on top. */
export type ShownCart = {
  lines: Line[];
  promo: string | null;
  applying: string | null;
  /** the server's amounts, or null while they are not known for this cart */
  totals: Pick<Cart, "subtotal" | "discount" | "delivery" | "total"> | null;
};

export const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

function withQuantity(lines: Line[], product: Omit<Line, "qty">, qty: number): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== product.sku);
  if (lines.some(l => l.sku === product.sku)) return lines.map(l => (l.sku === product.sku ? { ...l, qty } : l));
  return [...lines, { sku: product.sku, name: product.name, price: product.price, qty }];
}

export const quantityOf = (lines: Line[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;

/**
 * Each answer is the whole cart after every change the server has handled so far, so whatever is still
 * unanswered will be handled on top of it: replaying those changes predicts the cart they lead to.
 */
export function showCart(server: Cart, changes: Change[]): ShownCart {
  let { lines, promo } = server;
  let applying: string | null = null;
  for (const change of changes) {
    switch (change.kind) {
      case "quantity":
        lines = withQuantity(lines, change, change.qty);
        break;
      case "apply":
        applying = change.code;
        break;
      case "remove":
        promo = null;
        applying = null;
        break;
      case "reorder":
        for (const l of change.lines) lines = withQuantity(lines, l, quantityOf(lines, l.sku) + l.qty);
        break;
    }
  }
  return { lines, promo, applying, totals: changes.length ? null : server };
}
