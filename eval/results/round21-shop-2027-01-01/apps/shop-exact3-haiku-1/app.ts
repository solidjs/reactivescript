import * as api from './src/api.js';
import type { Aisle, Cart, Order, Product } from './src/api.js';

export function fetchProducts(aisle: string): Promise<Product[]> {
  return api.fetchProducts(aisle as Aisle);
}
export function fetchCart(): Promise<Cart> {
  return api.fetchCart();
}
export function setQuantity(sku: string, qty: number): Promise<Cart> {
  return api.setQuantity(sku, qty);
}
export function applyPromo(code: string): Promise<Cart> {
  return api.applyPromo(code);
}
export function removePromo(): Promise<Cart> {
  return api.removePromo();
}
export function placeOrder(): Promise<{ id: number; total: number }> {
  return api.placeOrder();
}
export function fetchOrders(): Promise<Order[]> {
  return api.fetchOrders();
}
export function fetchOrder(id: number): Promise<{ id: number; lines: { sku: string; name: string; price: number; qty: number }[] }> {
  return api.fetchOrder(id);
}
export function cancelOrder(id: number): Promise<{ id: number; status: "cancelled" }> {
  return api.cancelOrder(id);
}
export function reorder(id: number): Promise<Cart> {
  return api.reorder(id);
}
