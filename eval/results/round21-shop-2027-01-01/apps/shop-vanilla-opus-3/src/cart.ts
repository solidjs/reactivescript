// The cart as shown: the server's last answer with the changes it hasn't answered yet applied on top.
import type { Cart, Line } from "./api.js";

export type Change =
  | { kind: "quantity"; item: Omit<Line, "qty">; qty: number }
  | { kind: "apply"; code: string }
  | { kind: "remove-promo" }
  | { kind: "reorder"; lines: Line[] };

export const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

function withQuantity(lines: Line[], item: Omit<Line, "qty">, qty: number): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== item.sku);
  if (lines.some(l => l.sku === item.sku)) return lines.map(l => (l.sku === item.sku ? { ...l, qty } : l));
  return [...lines, { sku: item.sku, name: item.name, price: item.price, qty }];
}

export const quantityOf = (lines: Line[], sku: string): number => lines.find(l => l.sku === sku)?.qty ?? 0;

/** The lines and promo to show. `applying` is the code being applied, if that is the latest promo change. */
export function shownCart(server: Cart, waiting: Change[]): { lines: Line[]; promo: string | null; applying: string | null } {
  let { lines, promo } = server;
  let applying: string | null = null;
  for (const c of waiting) {
    switch (c.kind) {
      case "quantity": lines = withQuantity(lines, c.item, c.qty); break;
      case "reorder": for (const l of c.lines) lines = withQuantity(lines, l, quantityOf(lines, l.sku) + l.qty); break;
      case "apply": applying = c.code; break;
      case "remove-promo": applying = null; promo = null; break;
    }
  }
  return { lines, promo, applying };
}
