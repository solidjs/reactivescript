// The cart as shown: the server's last answer with the unanswered changes replayed over it.
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Cart, Line } from "./domain.ts"

/** A change to the cart that the server answers with the whole cart. */
export const Change = UiSchema.TaggedEnum({
  // Carries the name and price, so the line can be shown before the server has it.
  SetQuantity: { line: Line },
  ApplyPromo: { code: Schema.String },
  RemovePromo: {},
  Reorder: { orderId: Schema.Number, lines: Schema.Array(Line) }
})
export type Change = typeof Change.Type

export interface ShownCart {
  readonly lines: ReadonlyArray<Line>
  /** The applied code. */
  readonly promo: string | null
  /** The code waiting for the server. */
  readonly applying: string | null
}

// As the server does it: 0 takes the line out, and a product not in the cart goes at the end.
const setLine = (lines: ReadonlyArray<Line>, line: Line): ReadonlyArray<Line> => {
  if (line.qty <= 0) return lines.filter(({ sku }) => sku !== line.sku)
  return lines.some(({ sku }) => sku === line.sku)
    ? lines.map((held) => held.sku === line.sku ? { ...held, qty: line.qty } : held)
    : [...lines, line]
}

const addLine = (lines: ReadonlyArray<Line>, line: Line) =>
  setLine(lines, { ...line, qty: line.qty + quantityOf(lines, line.sku) })

export const quantityOf = (lines: ReadonlyArray<Line>, sku: string) =>
  lines.find((line) => line.sku === sku)?.qty ?? 0

const replay = (cart: ShownCart, change: Change): ShownCart =>
  Change.match(change, {
    SetQuantity: ({ line }) => ({ ...cart, lines: setLine(cart.lines, line) }),
    ApplyPromo: ({ code }) => ({ ...cart, applying: code }),
    RemovePromo: () => ({ ...cart, promo: null, applying: null }),
    Reorder: ({ lines }) => ({ ...cart, lines: lines.reduce(addLine, cart.lines) })
  })

export const show = (server: Cart, changes: ReadonlyArray<Change>): ShownCart =>
  changes.reduce(replay, { lines: server.lines, promo: server.promo, applying: null })

export const emptyCart: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 }
