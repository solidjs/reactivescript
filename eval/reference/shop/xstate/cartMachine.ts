import { assign, enqueueActions, fromPromise, setup, stopChild, type AnyActorRef } from "xstate";
import { applyPromo, fetchCart, placeOrder, removePromo, reorder, setQuantity, type Cart, type Line } from "./api";
import { errorMessage, mutation, type MutationEvent } from "./mutation";

/**
 * The cart: the app's, invoked by the app for as long as it runs (systemId "cart"), so every page talks to the same
 * one and a change outlives the page it was made on. `server` is the server's last answer (every change answers the
 * whole cart); `inAir` are the changes still out, in the order they were made. What is shown is the server's cart with
 * those laid over it: an answer that lands while another change is out can't take that change back, and a declined
 * change just leaves the list.
 */
export type Change =
  | { kind: "qty"; sku: string; name: string; price: number; qty: number }
  | { kind: "promo"; code: string }
  | { kind: "unpromo" }
  | { kind: "reorder"; id: number; lines: Line[] };
type Sent = { seq: number; change: Change; replyTo?: AnyActorRef };

type CartContext = {
  server: Cart | null;
  loadError: string;
  seq: number;
  inAir: Sent[];
  changeError: string;
  promoError: string;
  orderError: string;
  placed: { id: number; total: number } | null;
};
type CartEvent =
  | { type: "change"; change: Change; replyTo?: AnyActorRef }
  | { type: "retry" }
  | { type: "order" }
  | MutationEvent<Sent, Cart>;

/** what a reorder's sender hears when the server declines it */
export type ReorderFailed = { type: "reorder.failed"; message: string };

const send = (c: Change): Promise<Cart> =>
  c.kind === "qty" ? setQuantity(c.sku, c.qty) : c.kind === "promo" ? applyPromo(c.code) : c.kind === "unpromo" ? removePromo() : reorder(c.id);

function layOver(lines: Line[], c: Change): Line[] {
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

/** the cart as the pages show it */
export function shown(ctx: CartContext) {
  let lines = ctx.server?.lines ?? [];
  let promo = ctx.server?.promo ?? null;
  let applying: string | null = null;
  for (const { change: c } of ctx.inAir) {
    lines = layOver(lines, c);
    if (c.kind === "promo") { promo = c.code; applying = c.code; }
    if (c.kind === "unpromo") { promo = null; applying = null; }
  }
  return { lines, promo, applying, updating: ctx.inAir.length > 0, count: lines.reduce((n, l) => n + l.qty, 0) };
}

const changeId = (seq: number) => `change-${seq}`;

export const cartMachine = setup({
  types: { context: {} as CartContext, events: {} as CartEvent },
  actors: {
    fetchCart: fromPromise(() => fetchCart()),
    placeOrder: fromPromise(() => placeOrder()),
    change: mutation((s: Sent) => send(s.change)),
  },
}).createMachine({
  id: "cart",
  type: "parallel",
  context: { server: null, loadError: "", seq: 0, inAir: [], changeError: "", promoError: "", orderError: "", placed: null },
  states: {
    load: {
      initial: "loading",
      states: {
        loading: {
          invoke: {
            src: "fetchCart",
            onDone: { target: "ready", actions: assign({ server: ({ event }) => event.output }) },
            onError: { target: "failed", actions: assign({ loadError: ({ event }) => errorMessage(event.error) }) },
          },
        },
        failed: { on: { retry: "loading" } },
        ready: {
          on: {
            change: {
              actions: enqueueActions(({ context, event, enqueue }) => {
                const sent: Sent = { seq: context.seq + 1, change: event.change, replyTo: event.replyTo };
                const k = event.change.kind;
                enqueue.assign({
                  seq: sent.seq,
                  inAir: [...context.inAir, sent],
                  // a change starts with no error of its kind
                  ...(k === "qty" ? { changeError: "" } : k === "promo" || k === "unpromo" ? { promoError: "" } : {}),
                });
                enqueue.spawnChild("change", { id: changeId(sent.seq), input: sent });
              }),
            },
            "mutation.succeeded": {
              actions: [
                assign(({ context, event }) => ({ server: event.output, inAir: context.inAir.filter(s => s.seq !== event.input.seq) })),
                stopChild(({ event }) => changeId(event.input.seq)),
              ],
            },
            "mutation.failed": {
              actions: [
                enqueueActions(({ context, event, enqueue }) => {
                  const k = event.input.change.kind;
                  enqueue.assign({
                    inAir: context.inAir.filter(s => s.seq !== event.input.seq),
                    ...(k === "qty" ? { changeError: event.message } : k === "promo" || k === "unpromo" ? { promoError: event.message } : {}),
                  });
                  if (k === "reorder" && event.input.replyTo) enqueue.sendTo(event.input.replyTo, { type: "reorder.failed", message: event.message } satisfies ReorderFailed);
                }),
                stopChild(({ event }) => changeId(event.input.seq)),
              ],
            },
          },
        },
      },
    },
    order: {
      initial: "idle",
      states: {
        idle: { on: { order: { target: "placing", actions: assign({ orderError: "" }) } } },
        placing: {
          invoke: {
            src: "placeOrder",
            onDone: { target: "refreshing", actions: assign({ placed: ({ event }) => event.output }) },
            onError: { target: "idle", actions: assign({ orderError: ({ event }) => errorMessage(event.error) }) },
          },
        },
        // the server emptied the cart: ask it again, and keep the cart locked until it answers
        refreshing: {
          invoke: {
            src: "fetchCart",
            onDone: { target: "idle", actions: assign({ server: ({ event }) => event.output }) },
            onError: { target: "idle", actions: assign({ server: { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 } }) },
          },
        },
      },
    },
  },
});
