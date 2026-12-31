import { flight } from "./flights.js";

export const fetchProducts = aisle => flight("fetchProducts", [aisle]);
export const fetchCart = () => flight("fetchCart", []);
export const setQuantity = (sku, qty) => flight("setQuantity", [sku, qty]);
export const applyPromo = code => flight("applyPromo", [code]);
export const removePromo = () => flight("removePromo", []);
export const placeOrder = () => flight("placeOrder", []);
export const fetchOrders = () => flight("fetchOrders", []);
export const fetchOrder = id => flight("fetchOrder", [id]);
export const cancelOrder = id => flight("cancelOrder", [id]);
export const reorder = id => flight("reorder", [id]);
