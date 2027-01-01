import { useActorRef, useSelector } from "@xstate/react";
import { appMachine, type Page } from "./appMachine";
import { shownLines, unitsIn } from "./cart";
import { CartPage } from "./CartPage";
import { OrdersPage } from "./OrdersPage";
import { ShopPage } from "./ShopPage";

const PAGES: Page[] = ["shop", "cart", "orders"];

export default function App() {
  const appRef = useActorRef(appMachine);
  const page = useSelector(appRef, s => s.value);
  const cartRef = useSelector(appRef, s => s.context.cartRef);
  const cancellationsRef = useSelector(appRef, s => s.context.cancellationsRef);
  const count = useSelector(cartRef, s =>
    s.matches("ready") ? unitsIn(shownLines(s.context.server, s.context.pending)) : null,
  );
  const changeError = useSelector(cartRef, s => s.context.changeError);

  return (
    <>
      <header>
        <h1>Corner shop</h1>
        <nav>
          {PAGES.map(p => (
            <button
              key={p}
              type="button"
              data-testid={`tab-${p}`}
              aria-current={p === page ? "page" : undefined}
              onClick={() => appRef.send({ type: `open.${p}` })}
            >
              {p}
            </button>
          ))}
        </nav>
        <span data-testid="cart-count">{count === null ? "cart" : `cart (${count})`}</span>
      </header>
      {changeError !== null && (
        <p role="alert" data-testid="change-error">{`change error: ${changeError}`}</p>
      )}
      <main>
        {page === "shop" && <ShopPage cartRef={cartRef} />}
        {page === "cart" && <CartPage cartRef={cartRef} />}
        {page === "orders" && <OrdersPage cartRef={cartRef} cancellationsRef={cancellationsRef} />}
      </main>
    </>
  );
}
