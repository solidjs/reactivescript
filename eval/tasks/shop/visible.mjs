// Visible tests: the agent sees and runs these.
import { BAKERY, CART, EMPTY, FRUIT, O42, ORDERS, ORDER_ROWS, addOne, applyCode, cartOf, cartPage, count, lineRows, opened, orderLineRows, orderRow, ordersPage, onLine, productRow, selectOrder, totals, updating, withServer } from "./fixtures.mjs";

const [APPLE, BANANA] = FRUIT;

export default withServer([
  // opening, the badge and the shop page
  { name: "on open: the shop page loads, then shows the fruit aisle and the cart badge", async run(app) {
    await app.eq("cart-count", "cart");
    await app.see("products", "loading");
    await opened(app);
    await app.eq("cart-count", "cart (2)");
    await app.rows("product", [productRow(APPLE, 2), productRow(BANANA)]);
  } },
  { name: "a product list that fails shows its error, and retry asks again", async run(app) {
    await app.land("fetchCart:", CART);
    await app.fail("fetchProducts:fruit", "offline");
    await app.see("products", "error: offline");
    await app.click("retry");
    await app.see("products", "loading");
    await app.land("fetchProducts:fruit", FRUIT);
    await app.rows("product", [productRow(APPLE, 2), productRow(BANANA)]);
  } },
  { name: "another aisle shows its products", async run(app) {
    await opened(app);
    await app.click("aisle-bakery");
    await app.land("fetchProducts:bakery", BAKERY);
    await app.rows("product", BAKERY.map(p => productRow(p)));
  } },

  // adding from the shop
  { name: "add puts one in the cart at once and asks the server", async run(app) {
    await opened(app);
    await addOne(app, "Bananas");
    await app.rows("product", [productRow(APPLE, 2), productRow(BANANA, 1)]);
    await app.eq("cart-count", "cart (3)");
    await app.inAir("setQuantity:banana,1");
    await app.land("setQuantity:banana,1", cartOf([["apple", 2], ["banana", 1]]));
    await app.rows("product", [productRow(APPLE, 2), productRow(BANANA, 1)]);
    await app.eq("cart-count", "cart (3)");
  } },
  { name: "add on a product in the cart asks for one more than shown", async run(app) {
    await opened(app);
    await addOne(app, "Apples");
    await app.inAir("setQuantity:apple,3");
    await app.rows("product", [productRow(APPLE, 3), productRow(BANANA)]);
  } },
  { name: "a declined add goes back and shows the change error", async run(app) {
    await opened(app);
    await addOne(app, "Bananas");
    await app.fail("setQuantity:banana,1", "out of stock");
    await app.rows("product", [productRow(APPLE, 2), productRow(BANANA)]);
    await app.eq("cart-count", "cart (2)");
    await app.see("change-error", "change error: out of stock");
  } },
  { name: "add is disabled once the cart holds the product's stock", async run(app) {
    await opened(app, cartOf([["banana", 2]]));
    await app.nearDisabled("product", "Bananas", "add", true);
    await app.nearDisabled("product", "Apples", "add", false);
  } },

  // the cart page
  { name: "the cart page shows the lines and the server's totals", async run(app) {
    await opened(app);
    await cartPage(app);
    await app.rows("line", lineRows(CART));
    await totals(app, CART);
    await app.see("promo", "no promo");
  } },
  { name: "plus asks for one more than shown; the totals say updating until it is answered", async run(app) {
    await opened(app);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await app.rows("line", ["Apples × 3 · $1.50"]);
    await app.eq("cart-count", "cart (3)");
    await updating(app);
    const next = cartOf([["apple", 3]]);
    await app.land("setQuantity:apple,3", next);
    await totals(app, next);
  } },
  { name: "minus to zero and remove take the line away", async run(app) {
    await opened(app, cartOf([["apple", 1], ["banana", 2]]));
    await cartPage(app);
    await onLine(app, "Apples", "minus");
    await app.inAir("setQuantity:apple,0");
    await app.rows("line", ["Bananas × 2 · $0.60"]);
    await app.land("setQuantity:apple,0", cartOf([["banana", 2]]));
    await onLine(app, "Bananas", "remove");
    await app.inAir("setQuantity:banana,0");
    await app.land("setQuantity:banana,0", EMPTY);
    await app.see("empty", "your cart is empty");
    await app.eq("cart-count", "cart (0)");
  } },
  { name: "a declined change on the cart page goes back and shows the change error", async run(app) {
    await opened(app);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await app.fail("setQuantity:apple,3", "only 2 left");
    await app.rows("line", lineRows(CART));
    await totals(app, CART);
    await app.see("change-error", "change error: only 2 left");
  } },
  { name: "a cart that fails to load shows its error on the cart page, and retry asks again", async run(app) {
    await app.fail("fetchCart:", "offline");
    await app.land("fetchProducts:fruit", FRUIT);
    await app.eq("cart-count", "cart");
    await app.nearDisabled("product", "Apples", "add", true);
    await cartPage(app);
    await app.seePage("cart error: offline");
    await app.click("retry-cart");
    await app.seePage("loading cart");
    await app.land("fetchCart:", CART);
    await app.rows("line", lineRows(CART));
  } },

  // the promo code
  { name: "an applied promo shows while it is applied, then the server's discount", async run(app) {
    await opened(app);
    await cartPage(app);
    await applyCode(app, "SAVE10");
    await app.see("promo", "applying SAVE10…");
    await updating(app);
    const next = cartOf([["apple", 2]], "SAVE10");
    await app.land("applyPromo:SAVE10", next);
    await app.see("promo", "promo SAVE10");
    await totals(app, next);
    await app.hasValue("promo-input", "");
  } },
  { name: "a declined promo shows its error and keeps the code", async run(app) {
    await opened(app);
    await cartPage(app);
    await applyCode(app, "SAVE99");
    await app.fail("applyPromo:SAVE99", "unknown code");
    await app.see("promo-error", "promo error: unknown code");
    await app.hasValue("promo-input", "SAVE99");
    await app.see("promo", "no promo");
    await totals(app, CART);
  } },
  { name: "remove-promo takes the promo away at once", async run(app) {
    await opened(app, cartOf([["apple", 2]], "SAVE10"));
    await cartPage(app);
    await app.see("promo", "promo SAVE10");
    await app.click("remove-promo");
    await app.see("promo", "no promo");
    await updating(app);
    await app.land("removePromo:", CART);
    await totals(app, CART);
  } },

  // placing the order
  { name: "placing the order empties the cart and shows the order", async run(app) {
    await opened(app);
    await cartPage(app);
    await app.click("place-order");
    await app.see("order-status", "placing order…");
    await app.land("placeOrder:", { id: 43, total: CART.total });
    await app.see("order-status", "order #43 placed · $4.00");
    await app.see("empty", "your cart is empty");
    await app.eq("cart-count", "cart (0)");
  } },
  { name: "a declined order keeps the cart and shows the order error", async run(app) {
    await opened(app);
    await cartPage(app);
    await app.click("place-order");
    await app.fail("placeOrder:", "card declined");
    await app.see("order-error", "order error: card declined");
    await app.rows("line", lineRows(CART));
    await app.eq("cart-count", "cart (2)");
  } },
  { name: "place-order is disabled while a change is waiting for the server", async run(app) {
    await opened(app);
    await cartPage(app);
    await app.disabled("place-order", false);
    await onLine(app, "Apples", "plus");
    await app.disabled("place-order", true);
    await app.land("setQuantity:apple,3", cartOf([["apple", 3]]));
    await app.disabled("place-order", false);
  } },

  // pages
  { name: "the cart stays as it is across pages, a change in the air included", async run(app) {
    await opened(app);
    await addOne(app, "Bananas");
    await cartPage(app);
    await app.rows("line", ["Apples × 2 · $1.00", "Bananas × 1 · $0.30"]);
    await app.click("tab-orders");
    await app.eq("cart-count", "cart (3)");
    await app.land("setQuantity:banana,1", cartOf([["apple", 2], ["banana", 1]]));
    await app.click("tab-shop");
    await app.see("products", "loading");
    await app.land("fetchProducts:fruit", FRUIT);
    await app.rows("product", [productRow(APPLE, 2), productRow(BANANA, 1)]);
  } },

  // orders
  { name: "the orders page lists the orders, and selecting one shows its lines", async run(app) {
    await opened(app);
    await app.click("tab-orders");
    await app.see("orders", "loading orders");
    await app.land("fetchOrders:", ORDERS);
    await app.rows("order", ORDER_ROWS);
    await app.see("order-detail", "select an order");
    await app.clickText("order", "#42 ");
    await app.see("order-detail", "loading order");
    await app.land("fetchOrder:42", O42);
    await app.see("order-detail", "order #42", "placed");
    await app.rows("order-line", orderLineRows(O42));
  } },
  { name: "cancel shows cancelled at once; declined, it goes back with the error", async run(app) {
    await opened(app);
    await ordersPage(app);
    await selectOrder(app);
    await app.click("cancel");
    await app.rows("order", [orderRow({ ...ORDERS[0], status: "cancelled" }), ORDER_ROWS[1]]);
    await app.see("order-detail", "cancelled");
    await app.fail("cancelOrder:42", "already shipped");
    await app.rows("order", ORDER_ROWS);
    await app.see("order-detail", "cancel error: already shipped");
  } },
  { name: "reorder adds the order's lines to the cart at once", async run(app) {
    await opened(app);
    await ordersPage(app);
    await selectOrder(app);
    await app.click("reorder");
    await app.eq("cart-count", "cart (5)");
    const next = cartOf([["apple", 2], ["bread", 1], ["milk", 2]]);
    await app.land("reorder:42", next);
    await cartPage(app);
    await app.rows("line", lineRows(next));
    await totals(app, next);
  } },
]);
