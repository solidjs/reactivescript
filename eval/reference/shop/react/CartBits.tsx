import { useErrors, useShownCart } from "./cart";

export function CartCount() {
  const cart = useShownCart();
  return <span data-testid="cart-count">{cart.server ? `cart (${cart.count})` : "cart"}</span>;
}

export function ChangeError() {
  const { changeError } = useErrors();
  return changeError ? <p data-testid="change-error">change error: {changeError}</p> : null;
}
