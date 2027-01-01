import { createContext, useContext, useEffect, useReducer, type ReactNode } from "react";
import {
  applyPromo as applyPromoApi,
  fetchCart,
  placeOrder as placeOrderApi,
  removePromo as removePromoApi,
  reorder as reorderApi,
  setQuantity,
  type Cart,
  type Line,
} from "./api";
import {
  canPlace,
  canWrite,
  cartReducer,
  errorMessage,
  initialCartState,
  nextSeq,
  shown,
  type CartState,
  type Shown,
} from "./cart";

export type ReorderResult = { ok: true } | { ok: false; message: string };

export type CartValue = {
  state: CartState;
  shown: Shown | null;
  canWrite: boolean;
  canPlace: boolean;
  retry: () => void;
  changeQuantity: (sku: string, name: string, price: number, qty: number) => void;
  applyPromoCode: (typed: string) => void;
  removePromoCode: () => void;
  setPromoInput: (value: string) => void;
  placeOrder: () => void;
  reorder: (seq: number, orderId: number, lines: Line[]) => Promise<ReorderResult>;
};

const CartContext = createContext<CartValue | null>(null);

/** The one cart of the whole app: loaded when the app opens, kept across pages. */
export function CartProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(cartReducer, initialCartState);
  const attempt = state.attempt;

  useEffect(() => {
    let live = true;
    fetchCart().then(
      cart => { if (live) dispatch({ type: "loaded", attempt, cart }); },
      (e: unknown) => { if (live) dispatch({ type: "loadFailed", attempt, message: errorMessage(e) }); },
    );
    return () => { live = false; };
  }, [attempt]);

  const writable = canWrite(state);
  const track = (seq: number, answer: Promise<Cart>): void => {
    void answer.then(
      cart => dispatch({ type: "settled", seq, cart }),
      (e: unknown) => dispatch({ type: "declined", seq, message: errorMessage(e) }),
    );
  };

  const value: CartValue = {
    state,
    shown: shown(state),
    canWrite: writable,
    canPlace: canPlace(state),
    retry: () => dispatch({ type: "retry" }),
    changeQuantity(sku, name, price, qty) {
      if (!writable) return;
      const seq = nextSeq();
      dispatch({ type: "send", op: { kind: "qty", seq, sku, name, price, qty } });
      track(seq, setQuantity(sku, qty));
    },
    applyPromoCode(typed) {
      const code = typed.trim();
      if (!writable || code === "") return;
      const seq = nextSeq();
      dispatch({ type: "send", op: { kind: "promo", seq, code, typed } });
      track(seq, applyPromoApi(code));
    },
    removePromoCode() {
      if (!writable) return;
      const seq = nextSeq();
      dispatch({ type: "send", op: { kind: "promo", seq, code: null, typed: null } });
      track(seq, removePromoApi());
    },
    setPromoInput: value => dispatch({ type: "promoInput", value }),
    placeOrder() {
      if (!canPlace(state)) return;
      const seq = nextSeq();
      dispatch({ type: "placing" });
      void placeOrderApi().then(
        o => dispatch({ type: "orderPlaced", seq, id: o.id, total: o.total }),
        (e: unknown) => dispatch({ type: "orderDeclined", seq, message: errorMessage(e) }),
      );
    },
    reorder(seq, orderId, lines) {
      if (!writable) return Promise.resolve<ReorderResult>({ ok: false, message: "the cart is not loaded" });
      dispatch({ type: "send", op: { kind: "reorder", seq, lines } });
      return reorderApi(orderId).then<ReorderResult, ReorderResult>(
        cart => {
          dispatch({ type: "settled", seq, cart });
          return { ok: true };
        },
        (e: unknown) => {
          const message = errorMessage(e);
          dispatch({ type: "declined", seq, message });
          return { ok: false, message };
        },
      );
    },
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartValue {
  const value = useContext(CartContext);
  if (value === null) throw new Error("useCart must be used inside CartProvider");
  return value;
}
