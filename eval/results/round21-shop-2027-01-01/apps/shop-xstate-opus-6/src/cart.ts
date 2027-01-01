import type { Cart, Line } from "./api.js";

/** A cart change sent to the server and not answered yet. */
export type Change = { id: number } & (
  | {
      kind: "quantity";
      /** the line as it should be: `qty` is the new quantity, 0 takes it out */
      line: Line;
      /** the server already took a later quantity for this product, which is the one to show */
      overtaken?: boolean;
    }
  | { kind: "applyPromo"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; order: number; lines: Line[] }
);

/** What a button asks for; quantities are worked out from the cart as shown. */
export type ChangeRequest =
  | { kind: "step"; line: Omit<Line, "qty">; by: 1 | -1; stock?: number }
  | { kind: "remove"; line: Omit<Line, "qty"> }
  | { kind: "applyPromo"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; order: number; lines: Line[] };

export type ShownCart = { lines: Line[]; promo: string | null; applying: string | null };

/** A decline's message, and the last change made before the decline. */
export type Decline = { message: string; after: number };

export const quantityOf = (lines: Line[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;

function withQuantity(lines: Line[], { sku, name, price, qty }: Line): Line[] {
  if (qty <= 0) return lines.filter(l => l.sku !== sku);
  if (lines.some(l => l.sku === sku)) return lines.map(l => (l.sku === sku ? { ...l, qty } : l));
  return [...lines, { sku, name, price, qty }];
}

/** The cart as shown: the server's last answer with the unanswered changes on top. */
export function shownCart(server: Cart, pending: Change[]): ShownCart {
  let { lines, promo }: Pick<Cart, "lines" | "promo"> = server;
  let applying: string | null = null;
  for (const change of pending) {
    switch (change.kind) {
      case "quantity":
        if (!change.overtaken) lines = withQuantity(lines, change.line);
        break;
      case "reorder":
        for (const line of change.lines) {
          lines = withQuantity(lines, { ...line, qty: quantityOf(lines, line.sku) + line.qty });
        }
        break;
      case "applyPromo":
        applying = change.code;
        break;
      case "removePromo":
        promo = null;
        applying = null;
        break;
    }
  }
  return { lines, promo, applying };
}

/** The change a request makes to the cart as shown, or null when it makes none. */
export function toChange(request: ChangeRequest, id: number, shown: ShownCart): Change | null {
  switch (request.kind) {
    case "step": {
      const { line, by, stock = Infinity } = request;
      const now = quantityOf(shown.lines, line.sku);
      if (by > 0 ? now >= stock : now === 0) return null;
      return { id, kind: "quantity", line: { ...line, qty: now + by } };
    }
    case "remove":
      if (quantityOf(shown.lines, request.line.sku) === 0) return null;
      return { id, kind: "quantity", line: { ...request.line, qty: 0 } };
    default:
      return { ...request, id };
  }
}

/** The changes still unanswered once `done` has been accepted. */
export function afterAccepted(pending: Change[], done: Change): Change[] {
  return pending
    .filter(c => c.id !== done.id)
    .map(c =>
      c.kind === "quantity" && done.kind === "quantity" && c.line.sku === done.line.sku && c.id < done.id
        ? { ...c, overtaken: true }
        : c,
    );
}

/** An accepted change clears an error only if it was made after the decline. */
export const afterAnswer = (error: Decline | null, id: number) => (error && id > error.after ? null : error);

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
