import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorsContext, setupCart, type Errors } from "./cart";
import { CartCount, ChangeError } from "./CartBits";
import ShopPage from "./ShopPage";
import CartPage from "./CartPage";
import OrdersPage from "./OrdersPage";

type Page = "shop" | "cart" | "orders";

// One query client for the app: the cart lives in it for the app's lifetime. The shop's products and the orders are
// dropped as soon as their page closes (gcTime 0), so opening a page asks again.
function makeClient(errors: Errors) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false } },
  });
  setupCart(client, errors);
  return client;
}

export default function App() {
  // the errors of the cart's changes: the cart's, so the app's
  const [changeError, setChangeError] = useState("");
  const [promoError, setPromoError] = useState("");
  const [client] = useState(() => makeClient({ setChangeError, setPromoError }));
  const [page, setPage] = useState<Page>("shop");
  return (
    <QueryClientProvider client={client}>
      <ErrorsContext.Provider value={{ changeError, promoError }}>
      <nav>
        <button type="button" data-testid="tab-shop" onClick={() => setPage("shop")}>Shop</button>{" "}
        <button type="button" data-testid="tab-cart" onClick={() => setPage("cart")}>Cart</button>{" "}
        <button type="button" data-testid="tab-orders" onClick={() => setPage("orders")}>Orders</button>{" "}
        <CartCount />
      </nav>
      {page === "shop" ? <ShopPage /> : page === "cart" ? <CartPage /> : <OrdersPage />}
      <ChangeError />
      </ErrorsContext.Provider>
    </QueryClientProvider>
  );
}
