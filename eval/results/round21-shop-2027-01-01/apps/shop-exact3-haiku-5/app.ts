import * as api from './src/api.js';

type Aisle = Parameters<typeof api.fetchProducts>[0];
type Cart = Awaited<ReturnType<typeof api.fetchCart>>;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// Every call answers with a value, never a failure: the app shows the server's
// own message, which the host would otherwise prefix with the source's name.

export async function fetchProducts(aisle: string) {
  try {
    return { ok: true, items: await api.fetchProducts(aisle as Aisle), error: "" };
  } catch (e) {
    return { ok: false, items: [], error: message(e) };
  }
}

async function cartAnswer(call: Promise<Cart>) {
  try {
    return { ok: true, cart: await call, error: "" };
  } catch (e) {
    return { ok: false, cart: null, error: message(e) };
  }
}

export function fetchCart() {
  return cartAnswer(api.fetchCart());
}

export function setQuantity(sku: string, qty: number) {
  return cartAnswer(api.setQuantity(sku, qty));
}

export function applyPromo(code: string) {
  return cartAnswer(api.applyPromo(code));
}

export function removePromo() {
  return cartAnswer(api.removePromo());
}

export function reorder(id: number) {
  return cartAnswer(api.reorder(id));
}

export async function placeOrder() {
  try {
    const placed = await api.placeOrder();
    return { ok: true, id: placed.id, total: placed.total, error: "" };
  } catch (e) {
    return { ok: false, id: 0, total: 0, error: message(e) };
  }
}

export async function fetchOrders() {
  try {
    return { ok: true, items: await api.fetchOrders(), error: "" };
  } catch (e) {
    return { ok: false, items: [], error: message(e) };
  }
}

export async function fetchOrder(id: number) {
  try {
    const order = await api.fetchOrder(id);
    return { ok: true, id: order.id, lines: order.lines, error: "" };
  } catch (e) {
    return { ok: false, id, lines: [], error: message(e) };
  }
}

export async function cancelOrder(id: number) {
  try {
    await api.cancelOrder(id);
    return { ok: true, error: "" };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
