import type { Cart, Line } from "./api.js";

export type Item = Pick<Line, "sku" | "name" | "price">;

/** What the user asked for, relative to the cart as shown. */
export type Change =
  | { kind: "step"; item: Item; by: 1 | -1; max?: number }
  | { kind: "remove"; item: Item }
  | { kind: "applyPromo"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; orderId: number; lines: Line[] };

/** The request a change became. It stays in the list of writes until the server answers it. */
export type WriteRequest =
  | { kind: "quantity"; item: Item; qty: number }
  | { kind: "applyPromo"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; orderId: number; lines: Line[] };
export type Write = WriteRequest & { id: number };

export type ShownCart = { lines: Line[]; promo: string | null; applying: string | null };

export const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

function withQuantity(lines: Line[], item: Item, qty: number): Line[] {
  if (qty <= 0) return lines.filter((line) => line.sku !== item.sku);
  if (lines.some((line) => line.sku === item.sku)) {
    return lines.map((line) => (line.sku === item.sku ? { ...line, qty } : line));
  }
  return [...lines, { sku: item.sku, name: item.name, price: item.price, qty }];
}

export const quantityOf = (lines: Line[], sku: string) => lines.find((line) => line.sku === sku)?.qty ?? 0;

export const unitsIn = (lines: Line[]) => lines.reduce((sum, line) => sum + line.qty, 0);

function applyWrite(cart: ShownCart, write: Write): ShownCart {
  switch (write.kind) {
    case "quantity":
      return { ...cart, lines: withQuantity(cart.lines, write.item, write.qty) };
    case "applyPromo":
      return { ...cart, applying: write.code };
    case "removePromo":
      return { ...cart, promo: null, applying: null };
    case "reorder":
      return {
        ...cart,
        lines: write.lines.reduce(
          (lines, line) => withQuantity(lines, line, quantityOf(lines, line.sku) + line.qty),
          cart.lines,
        ),
      };
  }
}

/**
 * The cart on screen: the server's latest answer with the unanswered writes on top. Answers arrive in the order the
 * server handled them, so the latest one holds every write answered so far, and dropping a declined write undoes it.
 */
export function shownCart(cart: Cart, writes: Write[]): ShownCart {
  return writes.reduce(applyWrite, { lines: cart.lines, promo: cart.promo, applying: null });
}

/** The request for a change to the cart as shown, or null when there is nothing to ask. */
export function toRequest(shown: ShownCart, change: Change): WriteRequest | null {
  switch (change.kind) {
    case "step": {
      const held = quantityOf(shown.lines, change.item.sku);
      const qty = held + change.by;
      if (qty < 0 || (change.max !== undefined && qty > change.max)) return null;
      return { kind: "quantity", item: change.item, qty };
    }
    case "remove":
      return quantityOf(shown.lines, change.item.sku) > 0 ? { kind: "quantity", item: change.item, qty: 0 } : null;
    case "applyPromo":
      return change.code ? change : null;
    case "removePromo":
      return shown.promo !== null && shown.applying === null ? change : null;
    case "reorder":
      return change;
  }
}
