import type { Cart, Line } from "./api.js";

/** A cart change the server has not answered yet. Ids grow in the order the changes were made. */
export type Change = { id: number } & Edit;
export type Edit =
  | { kind: "quantity"; item: Omit<Line, "qty">; qty: number }
  | { kind: "applyPromo"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; orderId: number; lines: Line[] };

export type ShownPromo = { status: "none" } | { status: "applying"; code: string } | { status: "applied"; code: string };
export type ShownCart = { lines: Line[]; promo: ShownPromo };

export const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

/** The cart as shown: the server's last answer with the unanswered changes replayed over it. */
export function showCart(cart: Cart, changes: Change[]): ShownCart {
  let lines = cart.lines;
  let promo: ShownPromo = cart.promo === null ? { status: "none" } : { status: "applied", code: cart.promo };
  for (const change of changes) {
    switch (change.kind) {
      case "quantity":
        lines = withQuantity(lines, change.item, change.qty);
        break;
      case "reorder":
        for (const line of change.lines) lines = withQuantity(lines, line, quantityOf(lines, line.sku) + line.qty);
        break;
      case "applyPromo":
        promo = { status: "applying", code: change.code };
        break;
      case "removePromo":
        promo = { status: "none" };
        break;
    }
  }
  return { lines, promo };
}

function withQuantity(lines: Line[], { sku, name, price }: Omit<Line, "qty">, qty: number): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== sku);
  if (lines.some(l => l.sku === sku)) return lines.map(l => (l.sku === sku ? { ...l, qty } : l));
  return [...lines, { sku, name, price, qty }];
}

export const quantityOf = (lines: Line[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;
export const countUnits = (lines: Line[]) => lines.reduce((n, l) => n + l.qty, 0);
export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
