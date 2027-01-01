import * as api from './src/api.js';

// One export per source that app.contract calls. Declined changes arrive as
// rejected promises; the app reads their message.

export function fetchProducts(aisle: string) {
  return api.fetchProducts(aisle as api.Aisle);
}

export function fetchCart() {
  return api.fetchCart();
}

export function setQuantity(sku: string, qty: number) {
  return api.setQuantity(sku, qty);
}

export function applyPromo(code: string) {
  return api.applyPromo(code);
}

export function removePromo() {
  return api.removePromo();
}

export function placeOrder() {
  return api.placeOrder();
}

export function fetchOrders() {
  return api.fetchOrders();
}

export function fetchOrder(id: number) {
  return api.fetchOrder(id);
}

export function cancelOrder(id: number) {
  return api.cancelOrder(id);
}

export function reorder(id: number) {
  return api.reorder(id);
}
