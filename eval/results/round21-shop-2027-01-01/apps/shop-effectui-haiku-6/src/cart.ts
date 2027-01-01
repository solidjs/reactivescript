import type { Line, Pending } from "./model"

/** an amount in cents as the brief writes it: `$4.50` */
export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`

/**
 * The cart as the user sees it: the server's last answer with the writes still
 * in the air applied in the order they were made.
 */
export function shownLines(confirmed: ReadonlyArray<Line>, pending: ReadonlyArray<Pending>): Line[] {
  let lines: Line[] = confirmed.map((line) => ({ ...line }))
  for (const op of pending) {
    if (op._tag === "SetQuantity") {
      lines = setQuantity(lines, op.sku, op.name, op.price, op.qty)
    } else if (op._tag === "AddLines") {
      for (const added of op.lines) {
        lines = lines.some((line) => line.sku === added.sku)
          ? lines.map((line) => line.sku === added.sku ? { ...line, qty: line.qty + added.qty } : line)
          : [...lines, { sku: added.sku, name: added.name, price: added.price, qty: added.qty }]
      }
    }
  }
  return lines.filter((line) => line.qty > 0)
}

function setQuantity(lines: Line[], sku: string, name: string, price: number, qty: number): Line[] {
  if (!lines.some((line) => line.sku === sku)) {
    return qty > 0 ? [...lines, { sku, name, price, qty }] : lines
  }
  return lines.flatMap((line) => line.sku !== sku ? [line] : qty > 0 ? [{ ...line, qty }] : [])
}

/** the quantity of `sku` in the cart as shown */
export const shownQty = (lines: ReadonlyArray<Line>, sku: string): number =>
  lines.find((line) => line.sku === sku)?.qty ?? 0

/** the last promo write still in the air, if any */
export function lastPromoOp(pending: ReadonlyArray<Pending>): Pending | null {
  let last: Pending | null = null
  for (const op of pending) {
    if (op._tag === "ApplyPromo" || op._tag === "RemovePromo") last = op
  }
  return last
}

/** the promo code as shown: the last promo write's result, or the server's promo */
export function shownPromo(confirmed: string | null, pending: ReadonlyArray<Pending>): string | null {
  let promo = confirmed
  for (const op of pending) {
    if (op._tag === "ApplyPromo") promo = op.code
    else if (op._tag === "RemovePromo") promo = null
  }
  return promo
}

/** drops an error once a write issued after it was set is accepted */
export function clearAfter<T extends { readonly after: number }>(error: T | null, id: number): T | null {
  return error !== null && id > error.after ? null : error
}
