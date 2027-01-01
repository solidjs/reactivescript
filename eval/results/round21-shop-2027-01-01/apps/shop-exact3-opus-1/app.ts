// The shop's sources: Contract calls these by name, and each asks the backend once.
import * as api from './src/api.js';
import type { Aisle, Cart, Order, Line, Product } from './src/api.js';

export const fetchProducts = (aisle: Aisle): Promise<Product[]> => api.fetchProducts(aisle);
export const fetchCart = (): Promise<Cart> => api.fetchCart();
export const setQuantity = (sku: string, qty: number): Promise<Cart> => api.setQuantity(sku, qty);
export const applyPromo = (code: string): Promise<Cart> => api.applyPromo(code);
export const removePromo = (): Promise<Cart> => api.removePromo();
export const placeOrder = (): Promise<{ id: number; total: number }> => api.placeOrder();
export const fetchOrders = (): Promise<Order[]> => api.fetchOrders();
export const fetchOrder = (id: number): Promise<{ id: number; lines: Line[] }> => api.fetchOrder(id);
export const cancelOrder = (id: number): Promise<{ id: number; status: "cancelled" }> => api.cancelOrder(id);
export const reorder = (id: number): Promise<Cart> => api.reorder(id);
