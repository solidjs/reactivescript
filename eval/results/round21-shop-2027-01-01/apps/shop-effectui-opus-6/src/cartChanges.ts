import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Line, type ServerCart } from "./domain.ts"

/** A cart change the server hasn't answered yet. */
export const CartChange = UiSchema.TaggedEnum({
  // `line.qty` is the quantity asked for.
  SetQuantity: { id: Schema.Number, line: Line },
  ApplyPromo: { id: Schema.Number, code: Schema.String },
  RemovePromo: { id: Schema.Number },
  Reorder: { id: Schema.Number, orderId: Schema.Number, lines: Schema.Array(Line) }
})
export type CartChange = typeof CartChange.Type

const setLine = (lines: ReadonlyArray<Line>, line: Line): ReadonlyArray<Line> => {
  if (line.qty <= 0) return lines.filter((l) => l.sku !== line.sku)
  return lines.some((l) => l.sku === line.sku)
    ? lines.map((l) => l.sku === line.sku ? { ...l, qty: line.qty } : l)
    : [...lines, line]
}

const addLine = (lines: ReadonlyArray<Line>, line: Line): ReadonlyArray<Line> => {
  const held = lines.find((l) => l.sku === line.sku)?.qty ?? 0
  return setLine(lines, { ...line, qty: held + line.qty })
}

/** The cart as shown: what the server last answered, with the unanswered changes on top. */
export interface ShownCart {
  readonly lines: ReadonlyArray<Line>
  readonly count: number
  readonly promo: string | null
  /** The code being applied, if any. */
  readonly applying: string | null
  /** The server's amounts, or `null` while a change is unanswered. */
  readonly amounts: Pick<ServerCart, "subtotal" | "discount" | "delivery" | "total"> | null
}

export const showCart = (base: ServerCart, pending: ReadonlyArray<CartChange>): ShownCart => {
  let lines = base.lines
  let promo = base.promo
  let applying: string | null = null
  for (const change of pending) {
    switch (change._tag) {
      case "SetQuantity":
        lines = setLine(lines, change.line)
        break
      case "Reorder":
        lines = change.lines.reduce(addLine, lines)
        break
      case "ApplyPromo":
        applying = change.code
        break
      case "RemovePromo":
        promo = null
        applying = null
        break
    }
  }
  return {
    lines,
    count: lines.reduce((n, line) => n + line.qty, 0),
    promo,
    applying,
    amounts: pending.length === 0 ? base : null
  }
}
