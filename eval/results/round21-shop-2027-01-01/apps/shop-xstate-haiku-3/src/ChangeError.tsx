import { useSelector } from "@xstate/react";
import { useCartRef } from "./cartContext";

/** the last declined cart change, shown on whichever page is open */
export function ChangeError() {
  const cart = useCartRef();
  const error = useSelector(cart, (s) => s.context.changeError);
  if (!error) return null;
  return <p data-testid="change-error">{`change error: ${error.message}`}</p>;
}
