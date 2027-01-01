import * as api from './src/api.js';

// Replies carry the outcome as data: a declined or failed call returns ok = false with its message,
// so Contract reads every answer as a value.

type Line = { sku: string; name: string; price: number; qty: number };
type Cart = { lines: Line[]; promo: string | null; subtotal: number; discount: number; delivery: number; total: number };
type Product = { sku: string; name: string; price: number; stock: number };
type Listing = { ok: boolean; message: string; items: Product[] };
type OrderRow = { id: number; items: number; total: number; status: string };
type Orders = { ok: boolean; message: string; items: OrderRow[] };
type Detail = { ok: boolean; message: string; lines: Line[] };
type CartReply = { op: number; ok: boolean; message: string; code: string; cart: Cart; orderId: number; orderTotal: number };

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const NO_CART: Cart = { lines: [], promo: null, subtotal: 0, discount: 0, delivery: 0, total: 0 };

// `tries` only changes the arguments so that a retry asks again.
export async function listProducts(aisle: string, tries: number): Promise<Listing> {
  try {
    return { ok: true, message: "", items: await api.fetchProducts(aisle as "fruit" | "bakery" | "dairy") };
  } catch (e) {
    return { ok: false, message: messageOf(e), items: [] };
  }
}

export async function listOrders(): Promise<Orders> {
  try {
    return { ok: true, message: "", items: await api.fetchOrders() };
  } catch (e) {
    return { ok: false, message: messageOf(e), items: [] };
  }
}

export async function orderDetail(id: number): Promise<Detail> {
  try {
    const detail = await api.fetchOrder(id);
    return { ok: true, message: "", lines: detail.lines };
  } catch (e) {
    return { ok: false, message: messageOf(e), lines: [] };
  }
}

// One entry point for every cart-side call. `op` is echoed back so the app knows which send answered.
// `kind` is one of load, qty, apply, remove, reorder, order, cancel.
export async function cartCall(kind: string, sku: string, qty: number, code: string, n: number, op: number): Promise<CartReply> {
  const base = { op, code, orderId: n, orderTotal: 0, cart: NO_CART };
  try {
    switch (kind) {
      case "load":
        return { ...base, ok: true, message: "", cart: await api.fetchCart() };
      case "qty":
        return { ...base, ok: true, message: "", cart: await api.setQuantity(sku, qty) };
      case "apply":
        return { ...base, ok: true, message: "", cart: await api.applyPromo(code) };
      case "remove":
        return { ...base, ok: true, message: "", cart: await api.removePromo() };
      case "reorder":
        return { ...base, ok: true, message: "", cart: await api.reorder(n) };
      case "order": {
        const placed = await api.placeOrder();
        return { ...base, ok: true, message: "", orderId: placed.id, orderTotal: placed.total };
      }
      case "cancel":
        await api.cancelOrder(n);
        return { ...base, ok: true, message: "" };
      default:
        throw new Error("unknown cart call");
    }
  } catch (e) {
    return { ...base, ok: false, message: messageOf(e) };
  }
}
