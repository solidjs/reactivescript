import * as api from './src/api.js';

// The backend calls that Contract makes by name. They keep no state: `app.contract` holds the cart and what is
// still waiting for the server.

// Exact puts the source's name before the message of a failed call. The mark says where the server's own message starts;
// `said` in `app.contract` reads on from it.
const MARK = "server: ";

async function heard<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    throw new Error(MARK + (error instanceof Error ? error.message : String(error)));
  }
}

export const fetchProducts = (aisle: api.Aisle): Promise<api.Product[]> => heard(api.fetchProducts(aisle));
export const fetchCart = (): Promise<api.Cart> => heard(api.fetchCart());
export const setQuantity = (sku: string, qty: number): Promise<api.Cart> => heard(api.setQuantity(sku, qty));
export const applyPromo = (code: string): Promise<api.Cart> => heard(api.applyPromo(code));
export const removePromo = (): Promise<api.Cart> => heard(api.removePromo());
export const placeOrder = (): Promise<{ id: number; total: number }> => heard(api.placeOrder());
export const fetchOrders = (): Promise<api.Order[]> => heard(api.fetchOrders());
export const fetchOrder = (id: number): Promise<{ id: number; lines: api.Line[] }> => heard(api.fetchOrder(id));
export const cancelOrder = (id: number): Promise<{ id: number; status: "cancelled" }> => heard(api.cancelOrder(id));
export const reorder = (id: number): Promise<api.Cart> => heard(api.reorder(id));
