import type { Cart, Line } from "./api.js";

/** A cart change the server hasn't answered yet. `madeAt` orders it against errors and other changes. */
export type Change = { madeAt: number } & (
  | { kind: "quantity"; line: Line }
  | { kind: "apply"; code: string }
  | { kind: "removePromo" }
  | { kind: "reorder"; lines: Line[] }
);

export type Promo = { status: "none" } | { status: "applying" | "applied"; code: string };

/** The cart on screen: the server's last answer with every unanswered change made on top of it. */
export type ShownCart = {
  lines: Line[];
  promo: Promo;
  /** whether a discount is to be shown: a promo is applied, even while another one is being applied */
  discounted: boolean;
};

function setLine(lines: Line[], line: Line): Line[] {
  if (line.qty <= 0) return lines.filter(l => l.sku !== line.sku);
  if (lines.some(l => l.sku === line.sku)) return lines.map(l => (l.sku === line.sku ? { ...l, qty: line.qty } : l));
  return [...lines, line];
}

export const quantityOf = (lines: Line[], sku: string) => lines.find(l => l.sku === sku)?.qty ?? 0;

export function shownCart(server: Cart, changes: Change[]): ShownCart {
  let lines = server.lines;
  let applied = server.promo;
  let applying: string | null = null;
  for (const change of changes) {
    switch (change.kind) {
      case "quantity":
        lines = setLine(lines, change.line);
        break;
      case "reorder":
        for (const l of change.lines) lines = setLine(lines, { ...l, qty: quantityOf(lines, l.sku) + l.qty });
        break;
      case "apply":
        applying = change.code;
        break;
      case "removePromo":
        applied = applying = null;
        break;
    }
  }
  const promo: Promo =
    applying !== null ? { status: "applying", code: applying }
    : applied !== null ? { status: "applied", code: applied }
    : { status: "none" };
  return { lines, promo, discounted: applied !== null };
}
