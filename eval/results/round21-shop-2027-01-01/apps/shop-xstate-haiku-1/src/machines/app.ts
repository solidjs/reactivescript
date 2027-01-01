import { assign, enqueueActions, fromPromise, setup } from "xstate";
import { fetchCart, type Cart, type Line } from "../api.js";
import { errorMessage } from "../format";
import type { Answer, ServerCall } from "../server";
import { requestMachine } from "./request";

export type Page = "shop" | "cart" | "orders";

/** an error from a request, and the last request sent when it was declined: later requests clear it */
export type Failure = { message: string; after: number };
export type OrderFailure = Failure & { orderId: number };

export type PendingWrite = { id: number; call: ServerCall };

export type AppContext = {
  page: Page;
  /** the cart as the server last answered; null until it loads */
  cart: Cart | null;
  cartError: string | null;
  /** cart changes the server has not answered yet, in the order they were sent */
  pending: PendingWrite[];
  /** how many requests have been sent */
  sent: number;
  changeError: Failure | null;
  promoInput: string;
  promoError: Failure | null;
  lastOrder: { id: number; total: number } | null;
  orderError: Failure | null;
  cancelling: number[];
  cancelled: number[];
  cancelError: OrderFailure | null;
  reorderError: OrderFailure | null;
};

export type AppEvent =
  | { type: "GO"; page: Page }
  | { type: "RETRY_CART" }
  | { type: "ADJUST"; sku: string; name: string; price: number; by: number }
  | { type: "REMOVE"; sku: string; name: string; price: number }
  | { type: "PROMO_INPUT"; value: string }
  | { type: "APPLY_PROMO" }
  | { type: "REMOVE_PROMO" }
  | { type: "PLACE_ORDER" }
  | { type: "REORDER"; orderId: number; lines: Line[] }
  | { type: "CANCEL"; orderId: number }
  | { type: "ORDER_SELECTED"; orderId: number }
  | { type: "requestAccepted"; id: number; call: ServerCall; answer: Answer }
  | { type: "requestDeclined"; id: number; call: ServerCall; message: string };

export const EMPTY_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

/* ---- what the cart looks like on screen ---- */

export const isPlacing = (ctx: AppContext): boolean => ctx.pending.some((p) => p.call.type === "placeOrder");

/** the cart is loaded and nothing is being placed, so it can change */
export const isCartReady = (ctx: AppContext): boolean => ctx.cart !== null && !isPlacing(ctx);

/** some change is waiting for the server, so the amounts are not known yet */
export const amountsUpdating = (ctx: AppContext): boolean => ctx.pending.some((p) => p.call.type !== "placeOrder");

export const canPlaceOrder = (ctx: AppContext): boolean =>
  isCartReady(ctx) && ctx.pending.length === 0 && shownLines(ctx).length > 0;

/** the lines as the screen shows them: the server's cart with the changes still in the air applied */
export function shownLines(ctx: Pick<AppContext, "cart" | "pending">): Line[] {
  return ctx.pending.reduce<Line[]>((lines, { call }) => {
    if (call.type === "setQuantity") return setLine(lines, call);
    if (call.type === "reorder") return call.lines.reduce((acc, l) => addToLine(acc, l, l.qty), lines);
    return lines;
  }, ctx.cart?.lines ?? []);
}

export const shownQty = (lines: Line[], sku: string): number => lines.find((l) => l.sku === sku)?.qty ?? 0;

function setLine(lines: Line[], { sku, name, price, qty }: { sku: string; name: string; price: number; qty: number }): Line[] {
  if (qty === 0) return lines.filter((l) => l.sku !== sku);
  if (!lines.some((l) => l.sku === sku)) return [...lines, { sku, name, price, qty }];
  return lines.map((l) => (l.sku === sku ? { ...l, qty } : l));
}

function addToLine(lines: Line[], line: Line, qty: number): Line[] {
  const existing = lines.find((l) => l.sku === line.sku);
  if (!existing) return [...lines, { sku: line.sku, name: line.name, price: line.price, qty }];
  return lines.map((l) => (l.sku === line.sku ? { ...l, qty: l.qty + qty } : l));
}

export function cartCount(ctx: AppContext): string {
  if (ctx.cart === null) return "cart";
  return `cart (${shownLines(ctx).reduce((n, l) => n + l.qty, 0)})`;
}

export type PromoView = { kind: "none" } | { kind: "applying"; code: string } | { kind: "applied"; code: string };

/** the promo as the screen shows it: the last promo change still in the air, else the server's */
export function shownPromo(ctx: AppContext): PromoView {
  const last = [...ctx.pending].reverse().find((p) => p.call.type === "applyPromo" || p.call.type === "removePromo");
  if (last?.call.type === "applyPromo") return { kind: "applying", code: last.call.code };
  if (last) return { kind: "none" };
  return ctx.cart?.promo ? { kind: "applied", code: ctx.cart.promo } : { kind: "none" };
}

/* ---- answers and declines ---- */

/** an error clears once a request sent after it is accepted */
const clearIf = <F extends Failure>(failure: F | null, id: number): F | null =>
  failure && id > failure.after ? null : failure;

const isCartWrite = (call: ServerCall): boolean => call.type !== "cancelOrder";

type Accepted = Extract<AppEvent, { type: "requestAccepted" }>;
type Declined = Extract<AppEvent, { type: "requestDeclined" }>;

function accepted(ctx: AppContext, e: Accepted): Partial<AppContext> {
  const pending = ctx.pending.filter((p) => p.id !== e.id);
  const cart = e.answer.type === "cart" ? e.answer.cart : ctx.cart;
  const { call } = e;
  switch (call.type) {
    case "setQuantity":
      return { pending, cart, changeError: clearIf(ctx.changeError, e.id) };
    case "applyPromo":
      return {
        pending,
        cart,
        promoError: clearIf(ctx.promoError, e.id),
        // the input empties unless a different code was typed meanwhile
        promoInput: ctx.promoInput.trim() === call.code ? "" : ctx.promoInput,
      };
    case "removePromo":
      return { pending, cart, promoError: clearIf(ctx.promoError, e.id) };
    case "reorder":
      return { pending, cart, reorderError: clearIf(ctx.reorderError, e.id) };
    case "placeOrder":
      return {
        pending,
        cart: EMPTY_CART,
        lastOrder: e.answer.type === "placed" ? { id: e.answer.id, total: e.answer.total } : ctx.lastOrder,
        orderError: clearIf(ctx.orderError, e.id),
      };
    case "cancelOrder":
      return {
        cancelling: ctx.cancelling.filter((id) => id !== call.orderId),
        cancelled: ctx.cancelled.includes(call.orderId) ? ctx.cancelled : [...ctx.cancelled, call.orderId],
        cancelError: clearIf(ctx.cancelError, e.id),
      };
  }
}

function declined(ctx: AppContext, e: Declined): Partial<AppContext> {
  const pending = ctx.pending.filter((p) => p.id !== e.id);
  const failure: Failure = { message: e.message, after: ctx.sent };
  const { call } = e;
  switch (call.type) {
    case "setQuantity":
      return { pending, changeError: failure };
    case "applyPromo":
    case "removePromo":
      return { pending, promoError: failure };
    case "placeOrder":
      return { pending, orderError: failure };
    case "reorder":
      return { pending, reorderError: { ...failure, orderId: call.orderId } };
    case "cancelOrder":
      return {
        cancelling: ctx.cancelling.filter((id) => id !== call.orderId),
        cancelError: { ...failure, orderId: call.orderId },
      };
  }
}

/** the changes to make when `call` is sent, and the request actor that sends it */
function sending(ctx: AppContext, call: ServerCall) {
  const id = ctx.sent + 1;
  return {
    id,
    childId: `request-${id}`,
    changes: {
      sent: id,
      pending: isCartWrite(call) ? [...ctx.pending, { id, call }] : ctx.pending,
      cancelling: call.type === "cancelOrder" ? [...ctx.cancelling, call.orderId] : ctx.cancelling,
    } satisfies Partial<AppContext>,
  };
}

export const appMachine = setup({
  types: {
    context: {} as AppContext,
    events: {} as AppEvent,
  },
  actors: {
    request: requestMachine,
    loadCart: fromPromise<Cart>(() => fetchCart()),
  },
  guards: {
    cartReady: ({ context }) => isCartReady(context),
    canApplyPromo: ({ context }) => isCartReady(context) && context.promoInput.trim() !== "",
    canPlaceOrder: ({ context }) => canPlaceOrder(context),
  },
}).createMachine({
  id: "app",
  context: {
    page: "shop",
    cart: null,
    cartError: null,
    pending: [],
    sent: 0,
    changeError: null,
    promoInput: "",
    promoError: null,
    lastOrder: null,
    orderError: null,
    cancelling: [],
    cancelled: [],
    cancelError: null,
    reorderError: null,
  },
  on: {
    GO: { actions: assign({ page: ({ event }) => event.page }) },
    PROMO_INPUT: { actions: assign({ promoInput: ({ event }) => event.value }) },
    ORDER_SELECTED: { actions: assign({ cancelError: null, reorderError: null }) },
    requestAccepted: { actions: assign(({ context, event }) => accepted(context, event)) },
    requestDeclined: { actions: assign(({ context, event }) => declined(context, event)) },

    ADJUST: {
      guard: "cartReady",
      actions: enqueueActions(({ context, event, enqueue }) => {
        const qty = Math.max(0, shownQty(shownLines(context), event.sku) + event.by);
        const call: ServerCall = { type: "setQuantity", sku: event.sku, name: event.name, price: event.price, qty };
        const next = sending(context, call);
        enqueue.assign(next.changes);
        enqueue.spawnChild("request", { id: next.childId, input: { id: next.id, call } });
      }),
    },
    REMOVE: {
      guard: "cartReady",
      actions: enqueueActions(({ context, event, enqueue }) => {
        const call: ServerCall = { type: "setQuantity", sku: event.sku, name: event.name, price: event.price, qty: 0 };
        const next = sending(context, call);
        enqueue.assign(next.changes);
        enqueue.spawnChild("request", { id: next.childId, input: { id: next.id, call } });
      }),
    },
    APPLY_PROMO: {
      guard: "canApplyPromo",
      actions: enqueueActions(({ context, enqueue }) => {
        const call: ServerCall = { type: "applyPromo", code: context.promoInput.trim() };
        const next = sending(context, call);
        enqueue.assign(next.changes);
        enqueue.spawnChild("request", { id: next.childId, input: { id: next.id, call } });
      }),
    },
    REMOVE_PROMO: {
      guard: "cartReady",
      actions: enqueueActions(({ context, enqueue }) => {
        const call: ServerCall = { type: "removePromo" };
        const next = sending(context, call);
        enqueue.assign(next.changes);
        enqueue.spawnChild("request", { id: next.childId, input: { id: next.id, call } });
      }),
    },
    PLACE_ORDER: {
      guard: "canPlaceOrder",
      actions: enqueueActions(({ context, enqueue }) => {
        const call: ServerCall = { type: "placeOrder" };
        const next = sending(context, call);
        enqueue.assign(next.changes);
        enqueue.spawnChild("request", { id: next.childId, input: { id: next.id, call } });
      }),
    },
    REORDER: {
      guard: "cartReady",
      actions: enqueueActions(({ context, event, enqueue }) => {
        const call: ServerCall = { type: "reorder", orderId: event.orderId, lines: event.lines };
        const next = sending(context, call);
        enqueue.assign(next.changes);
        enqueue.spawnChild("request", { id: next.childId, input: { id: next.id, call } });
      }),
    },
    CANCEL: {
      actions: enqueueActions(({ context, event, enqueue }) => {
        const call: ServerCall = { type: "cancelOrder", orderId: event.orderId };
        const next = sending(context, call);
        enqueue.assign(next.changes);
        enqueue.spawnChild("request", { id: next.childId, input: { id: next.id, call } });
      }),
    },
  },
  initial: "loadingCart",
  states: {
    loadingCart: {
      invoke: {
        src: "loadCart",
        onDone: {
          target: "cartLoaded",
          actions: assign({ cart: ({ event }) => event.output, cartError: null }),
        },
        onError: {
          target: "cartFailed",
          actions: assign({ cartError: ({ event }) => errorMessage(event.error) }),
        },
      },
    },
    cartFailed: {
      on: {
        RETRY_CART: { target: "loadingCart", actions: assign({ cartError: null }) },
      },
    },
    cartLoaded: {},
  },
});
