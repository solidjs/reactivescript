import type { Cart, Line } from "./api.js";

/** A change sent to the server and not answered yet. */
export type CartChange =
  | { kind: "quantity"; item: Omit<Line, "qty">; qty: number }
  | { kind: "apply"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; lines: Line[] };

/** The cart as the user sees it: the server's last answer with the unanswered changes on top. */
export type ShownCart = { lines: Line[]; promo: string | null; applying: string | null };

export const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

function withQuantity(lines: Line[], item: Omit<Line, "qty">, qty: number): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== item.sku);
  if (lines.some(l => l.sku === item.sku)) return lines.map(l => (l.sku === item.sku ? { ...l, qty } : l));
  return [...lines, { sku: item.sku, name: item.name, price: item.price, qty }];
}

function applyChange(cart: ShownCart, change: CartChange): ShownCart {
  switch (change.kind) {
    case "quantity":
      return { ...cart, lines: withQuantity(cart.lines, change.item, change.qty) };
    case "apply":
      return { ...cart, applying: change.code };
    case "removePromo":
      return { ...cart, promo: null, applying: null };
    case "reorder":
      return {
        ...cart,
        lines: change.lines.reduce((lines, l) => withQuantity(lines, l, quantityOf(lines, l.sku) + l.qty), cart.lines),
      };
  }
}

export function showCart(server: Cart, pending: readonly CartChange[]): ShownCart {
  return pending.reduce(applyChange, { lines: server.lines, promo: server.promo, applying: null });
}

export const quantityOf = (lines: readonly Line[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;
export const unitsIn = (lines: readonly Line[]) => lines.reduce((n, l) => n + l.qty, 0);
export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
