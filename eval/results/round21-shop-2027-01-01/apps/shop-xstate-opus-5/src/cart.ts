import type { Cart, Line } from "./api.js";

/** A change to the cart that the server has not answered yet. */
export type Change = { id: string } & (
  | { kind: "quantity"; item: Item; qty: number }
  | { kind: "applyPromo"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; orderId: number; lines: Line[] }
);
/** What a new line needs besides its quantity. */
export type Item = Pick<Line, "sku" | "name" | "price">;

export const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

export const quantityOf = (lines: Line[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;
export const unitsIn = (lines: Line[]) => lines.reduce((n, l) => n + l.qty, 0);

function withQuantity(lines: Line[], { sku, name, price }: Item, qty: number): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== sku);
  if (lines.some(l => l.sku === sku)) return lines.map(l => (l.sku === sku ? { ...l, qty } : l));
  return [...lines, { sku, name, price, qty }];
}

/** The lines as shown: the server's last answer with the unanswered changes made on top of it. */
export function shownLines(server: Cart, pending: Change[]): Line[] {
  return pending.reduce((lines, change) => {
    switch (change.kind) {
      case "quantity":
        return withQuantity(lines, change.item, change.qty);
      case "reorder":
        return change.lines.reduce((ls, l) => withQuantity(ls, l, quantityOf(ls, l.sku) + l.qty), lines);
      default:
        return lines;
    }
  }, server.lines);
}

/** The promo as shown: the code that is applied, and the one being applied. */
export function shownPromo(server: Cart, pending: Change[]) {
  let applied = server.promo;
  let applying: string | null = null;
  for (const change of pending) {
    if (change.kind === "applyPromo") applying = change.code;
    else if (change.kind === "removePromo") applied = applying = null;
  }
  return { applied, applying };
}
