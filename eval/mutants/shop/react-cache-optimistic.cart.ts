// The cart, as TanStack Query keeps it. The server's last answer is the ["cart"] query; every change is a mutation
// under the ["cart"] key whose variables say what it changes. What the app shows is the server's cart with the changes
// still in the air laid over it, in the order they were made ("optimistic updates via the UI", TanStack Query's own
// recommendation for concurrent mutations): nothing is written to the cache until the server answers, so nothing has to
// be rolled back, and an answer that lands while another change is out can't take that change back.
import { createContext, useContext } from "react";
import { QueryClient, useIsMutating, useMutationState, useQuery } from "@tanstack/react-query";
import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity, type Cart, type Line } from "./api";

export const cartKey = ["cart"] as const;
export type Change =
  | { kind: "qty"; sku: string; name: string; price: number; qty: number }
  | { kind: "promo"; code: string }
  | { kind: "unpromo" }
  | { kind: "reorder"; id: number; lines: Line[] };

export const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

function run(change: Change): Promise<Cart> {
  switch (change.kind) {
    case "qty": return setQuantity(change.sku, change.qty);
    case "promo": return applyPromo(change.code);
    case "unpromo": return removePromo();
    case "reorder": return reorder(change.id);
  }
}

export type Errors = { setChangeError: (m: string) => void; setPromoError: (m: string) => void };
const errorOf = (c: Change, e: Errors) => (c.kind === "qty" ? e.setChangeError : c.kind === "promo" || c.kind === "unpromo" ? e.setPromoError : null);

/** shared by every page: a change's answer is the whole cart, so it becomes the query's data. A change clears its
 *  kind's error when it starts and shows its own when it is declined (the reorder's error is its detail's). */
export function setupCart(client: QueryClient, errors: Errors) {
  client.setMutationDefaults(cartKey, {
    mutationFn: (change: Change) => run(change),
    onMutate: async (change: Change) => {
      errorOf(change, errors)?.("");
      await client.cancelQueries({ queryKey: cartKey });
      const previous = client.getQueryData<Cart>(cartKey);
      if (previous) client.setQueryData<Cart>(cartKey, { ...previous, lines: apply(previous.lines, change), promo: change.kind === "promo" ? change.code : change.kind === "unpromo" ? null : previous.promo });
      return { previous };
    },
    onSuccess: (cart: Cart) => client.setQueryData(cartKey, cart),
    onError: (e: Error, change: Change, ctx: unknown) => { const p = (ctx as { previous?: Cart } | undefined)?.previous; if (p) client.setQueryData(cartKey, p); errorOf(change, errors)?.(e.message); },
  });
  client.setMutationDefaults(["order"], {
    mutationFn: () => placeOrder(),
    // the server emptied the cart: ask it again, and stay pending until it answers
    onSuccess: () => client.invalidateQueries({ queryKey: cartKey }),
  });
}

function apply(lines: Line[], c: Change): Line[] {
  if (c.kind === "qty") {
    if (c.qty === 0) return lines.filter(l => l.sku !== c.sku);
    if (lines.some(l => l.sku === c.sku)) return lines.map(l => (l.sku === c.sku ? { ...l, qty: c.qty } : l));
    return [...lines, { sku: c.sku, name: c.name, price: c.price, qty: c.qty }];
  }
  if (c.kind === "reorder") {
    const out = lines.map(l => ({ ...l, qty: l.qty + c.lines.filter(a => a.sku === l.sku).reduce((n, a) => n + a.qty, 0) }));
    return [...out, ...c.lines.filter(a => !lines.some(l => l.sku === a.sku))];
  }
  return lines;
}

/** the cart as the app shows it: the server's, with the changes in the air laid over it */
export function useShownCart() {
  // asked once for the app; a page that opens after a failure shows it (and its retry) rather than asking again
  const query = useQuery({ queryKey: cartKey, queryFn: fetchCart, retryOnMount: false });
  const inAir = useMutationState({ filters: { mutationKey: cartKey, status: "pending" }, select: m => m.state.variables as Change });
  const placing = useIsMutating({ mutationKey: ["order"] }) > 0;
  const server = query.data;
  let lines = server?.lines ?? [];
  let promo = server?.promo ?? null;
  let applying: string | null = null;
  for (const c of inAir) if (c.kind === "promo") applying = c.code;
  return {
    query, server, lines, promo, applying, placing,
    updating: inAir.length > 0,
    count: lines.reduce((n, l) => n + l.qty, 0),
    canChange: server !== undefined && !placing,
  };
}

export const ErrorsContext = createContext({ changeError: "", promoError: "" });
export const useErrors = () => useContext(ErrorsContext);
