import {
  applyPromo,
  cancelOrder,
  placeOrder,
  removePromo,
  reorder,
  setQuantity,
  type Cart,
  type Line,
} from "./api.js";

/** a request that changes something on the server */
export type ServerCall =
  | { type: "setQuantity"; sku: string; name: string; price: number; qty: number }
  | { type: "applyPromo"; code: string }
  | { type: "removePromo" }
  | { type: "placeOrder" }
  | { type: "reorder"; orderId: number; lines: Line[] }
  | { type: "cancelOrder"; orderId: number };

/** what the server answered */
export type Answer =
  | { type: "cart"; cart: Cart }
  | { type: "placed"; id: number; total: number }
  | { type: "cancelled"; id: number };

export async function send(call: ServerCall): Promise<Answer> {
  switch (call.type) {
    case "setQuantity":
      return { type: "cart", cart: await setQuantity(call.sku, call.qty) };
    case "applyPromo":
      return { type: "cart", cart: await applyPromo(call.code) };
    case "removePromo":
      return { type: "cart", cart: await removePromo() };
    case "placeOrder": {
      const order = await placeOrder();
      return { type: "placed", id: order.id, total: order.total };
    }
    case "reorder":
      return { type: "cart", cart: await reorder(call.orderId) };
    case "cancelOrder": {
      const order = await cancelOrder(call.orderId);
      return { type: "cancelled", id: order.id };
    }
  }
}
