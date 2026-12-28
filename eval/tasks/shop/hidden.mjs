// Hidden tests: never shown to the agent. Every requirement here is in the brief; the orders of answers are the
// server's business (a test decides when each answer lands).
import { BAKERY, CART, DAIRY, EMPTY, FRUIT, O41, O42, ORDERS, ORDER_ROWS, addOne, applyCode, cartOf, cartPage, count, lineRows, opened, orderLineRows, orderRow, ordersPage, onLine, productRow, selectOrder, totals, updating, withServer } from "./fixtures.mjs";
import { chooseAisle, selectAnotherOrder } from "./switch.mjs";

const [APPLE, BANANA] = FRUIT;
const AB = cartOf([["apple", 2], ["banana", 1]]);   // apples 2, bananas 1
const fruitRows = (a, b) => [productRow(APPLE, a), productRow(BANANA, b)];
/** every button that changes the cart, on the page that is open, is disabled */
async function noChanges(app) {
  for (const id of ["add", "plus", "minus", "remove", "apply", "remove-promo", "reorder"]) {
    const n = await app.page.locator(`[data-testid="${id}"]`).count();
    for (let i = 0; i < n; i++) await app.disabled(id, true, i);
  }
}

export default withServer([
  // ---- the shop page
  { name: "another aisle: loading at once, or the old list kept whole with loading, then the new list", async run(app) {
    await opened(app);
    await chooseAisle(app, "dairy", fruitRows(2, 0));
    await app.land("fetchProducts:dairy", DAIRY);
    await app.rows("product", DAIRY.map(p => productRow(p)));
  } },
  { name: "an aisle's answer that lands after another aisle was chosen never shows", async run(app) {
    await opened(app);
    await app.click("aisle-bakery");
    await app.click("aisle-dairy");
    await app.land("fetchProducts:dairy", DAIRY);
    await app.land("fetchProducts:bakery", BAKERY);
    await app.rows("product", DAIRY.map(p => productRow(p)));
  } },
  { name: "three quick adds ask for 3, 4 and 5, and the shop shows 5", async run(app) {
    await opened(app);
    await addOne(app, "Apples"); await addOne(app, "Apples"); await addOne(app, "Apples");
    await app.rows("product", fruitRows(5, 0));
    await app.eq("cart-count", "cart (5)");
    for (const q of [3, 4, 5]) await app.land(`setQuantity:apple,${q}`, cartOf([["apple", q]]));
    await app.rows("product", fruitRows(5, 0));
    await app.eq("cart-count", "cart (5)");
  } },
  { name: "add is disabled at stock counting adds still waiting for the server", async run(app) {
    await opened(app);
    await addOne(app, "Bananas");
    await addOne(app, "Bananas");
    await app.nearDisabled("product", "Bananas", "add", true);
    await app.inAir("setQuantity:banana,1");
    await app.land("setQuantity:banana,1", AB);
    await app.nearDisabled("product", "Bananas", "add", true);
    await app.land("setQuantity:banana,2", cartOf([["apple", 2], ["banana", 2]]));
    await app.nearDisabled("product", "Bananas", "add", true);
  } },
  { name: "a declined add, then an accepted one: the error is gone and the shop shows the server's cart", async run(app) {
    await opened(app);
    await addOne(app, "Bananas");
    await app.fail("setQuantity:banana,1", "out of stock");
    await app.see("change-error", "change error: out of stock");
    await addOne(app, "Apples");
    await app.land("setQuantity:apple,3", cartOf([["apple", 3]]));
    if (await app.exists("change-error")) await app.notSee("change-error", "out of stock");
    await app.rows("product", fruitRows(3, 0));
  } },
  { name: "two adds, the first declined after the second was accepted", async run(app) {
    await opened(app);
    await addOne(app, "Bananas");
    await addOne(app, "Apples");
    await app.land("setQuantity:apple,3", cartOf([["apple", 3]]));
    await app.rows("product", fruitRows(3, 1));
    await app.fail("setQuantity:banana,1", "out of stock");
    await app.rows("product", fruitRows(3, 0));
    await app.eq("cart-count", "cart (3)");
    await app.see("change-error", "change error: out of stock");
  } },
  { name: "the shop shows its products while the cart can't load, and its adds stay disabled", async run(app) {
    await app.fail("fetchCart:", "offline");
    await app.land("fetchProducts:fruit", FRUIT);
    await app.rows("product", fruitRows(0, 0));
    await app.nearDisabled("product", "Apples", "add", true);
    await app.nearDisabled("product", "Bananas", "add", true);
  } },
  { name: "a product list that failed leaves the cart page working", async run(app) {
    await app.land("fetchCart:", CART);
    await app.fail("fetchProducts:fruit", "offline");
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await app.land("setQuantity:apple,3", cartOf([["apple", 3]]));
    await totals(app, cartOf([["apple", 3]]));
  } },
  { name: "opening the shop again starts it on fruit, loading again", async run(app) {
    await opened(app);
    await app.click("aisle-dairy");
    await app.land("fetchProducts:dairy", DAIRY);
    await cartPage(app);
    await app.click("tab-shop");
    await app.see("products", "loading");
    await app.land("fetchProducts:fruit", FRUIT);
    await app.rows("product", fruitRows(2, 0));
  } },

  // ---- changes that outlive the page they were made on
  { name: "an add made on the shop page, answered while the cart page is open", async run(app) {
    await opened(app);
    await addOne(app, "Bananas");
    await cartPage(app);
    await app.rows("line", ["Apples × 2 · $1.00", "Bananas × 1 · $0.30"]);
    await updating(app);
    await app.disabled("place-order", true);
    await app.land("setQuantity:banana,1", AB);
    await app.rows("line", lineRows(AB));
    await totals(app, AB);
    await app.disabled("place-order", false);
  } },
  { name: "an add made on the shop page, declined while the orders page is open", async run(app) {
    await opened(app);
    await addOne(app, "Bananas");
    await app.click("tab-orders");
    await app.land("fetchOrders:", ORDERS);
    await app.eq("cart-count", "cart (3)");
    await app.fail("setQuantity:banana,1", "out of stock");
    await app.eq("cart-count", "cart (2)");
    await app.see("change-error", "change error: out of stock");
  } },
  { name: "a change made on the cart page, declined after going back to the shop", async run(app) {
    await opened(app);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await app.click("tab-shop");
    await app.land("fetchProducts:fruit", FRUIT);
    await app.rows("product", fruitRows(3, 0));
    await app.fail("setQuantity:apple,3", "only 2 left");
    await app.rows("product", fruitRows(2, 0));
    await app.see("change-error", "change error: only 2 left");
  } },

  // ---- whole-cart answers
  { name: "two lines changed, the first answered first: the second line keeps its change, the totals wait", async run(app) {
    await opened(app, AB);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await onLine(app, "Bananas", "plus");
    await app.land("setQuantity:apple,3", cartOf([["apple", 3], ["banana", 1]]));
    await app.rows("line", ["Apples × 3 · $1.50", "Bananas × 2 · $0.60"]);
    await app.eq("cart-count", "cart (5)");
    await updating(app);
    await app.disabled("place-order", true);
    const both = cartOf([["apple", 3], ["banana", 2]]);
    await app.land("setQuantity:banana,2", both);
    await app.rows("line", lineRows(both));
    await totals(app, both);
    await app.disabled("place-order", false);
  } },
  { name: "two lines changed, the second answered first", async run(app) {
    await opened(app, AB);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await onLine(app, "Bananas", "plus");
    await app.land("setQuantity:banana,2", cartOf([["apple", 2], ["banana", 2]]));
    await app.rows("line", ["Apples × 3 · $1.50", "Bananas × 2 · $0.60"]);
    await updating(app);
    const both = cartOf([["apple", 3], ["banana", 2]]);
    await app.land("setQuantity:apple,3", both);
    await app.rows("line", lineRows(both));
    await totals(app, both);
  } },
  { name: "two lines changed, the first declined after the second was accepted", async run(app) {
    await opened(app, AB);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await onLine(app, "Bananas", "plus");
    const b2 = cartOf([["apple", 2], ["banana", 2]]);
    await app.land("setQuantity:banana,2", b2);
    await app.fail("setQuantity:apple,3", "only 2 left");
    await app.rows("line", lineRows(b2));
    await totals(app, b2);
    await app.eq("cart-count", "cart (4)");
    await app.see("change-error", "change error: only 2 left");
  } },
  { name: "two lines changed, the second declined after the first was accepted", async run(app) {
    await opened(app, AB);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await onLine(app, "Bananas", "plus");
    const a3 = cartOf([["apple", 3], ["banana", 1]]);
    await app.land("setQuantity:apple,3", a3);
    await app.fail("setQuantity:banana,2", "only 1 left");
    await app.rows("line", lineRows(a3));
    await totals(app, a3);
    await app.see("change-error", "change error: only 1 left");
  } },
  { name: "one line changed twice: the first answer doesn't take the second change back", async run(app) {
    await opened(app);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await onLine(app, "Apples", "plus");
    await app.land("setQuantity:apple,3", cartOf([["apple", 3]]));
    await app.rows("line", ["Apples × 4 · $2.00"]);
    await updating(app);
    await app.land("setQuantity:apple,4", cartOf([["apple", 4]]));
    await totals(app, cartOf([["apple", 4]]));
  } },
  { name: "a line taken out and declined comes back in its place", async run(app) {
    const three = cartOf([["apple", 2], ["banana", 1], ["milk", 1]]);
    await opened(app, three);
    await cartPage(app);
    await onLine(app, "Bananas", "remove");
    await app.rows("line", ["Apples × 2 · $1.00", "Milk × 1 · $1.10"]);
    await app.fail("setQuantity:banana,0", "locked");
    await app.rows("line", lineRows(three));
    await totals(app, three);
  } },
  { name: "a line taken out while another line's change is out", async run(app) {
    await opened(app, AB);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await onLine(app, "Bananas", "remove");
    await app.land("setQuantity:apple,3", cartOf([["apple", 3], ["banana", 1]]));
    await app.rows("line", ["Apples × 3 · $1.50"]);
    const a3 = cartOf([["apple", 3]]);
    await app.land("setQuantity:banana,0", a3);
    await app.rows("line", lineRows(a3));
    await totals(app, a3);
  } },

  // ---- the promo code
  { name: "a promo applied while a change is out: the totals wait for both", async run(app) {
    await opened(app);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await applyCode(app, "SAVE10");
    await app.land("setQuantity:apple,3", cartOf([["apple", 3]]));
    await app.see("promo", "applying SAVE10…");
    await app.rows("line", ["Apples × 3 · $1.50"]);
    await updating(app);
    const both = cartOf([["apple", 3]], "SAVE10");
    await app.land("applyPromo:SAVE10", both);
    await app.see("promo", "promo SAVE10");
    await totals(app, both);
  } },
  { name: "a promo answered before a change made earlier: the line keeps its change, the totals wait", async run(app) {
    await opened(app);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await applyCode(app, "SAVE10");
    await app.land("applyPromo:SAVE10", cartOf([["apple", 2]], "SAVE10"));
    await app.rows("line", ["Apples × 3 · $1.50"]);
    await app.see("promo", "promo SAVE10");
    await updating(app);
    const both = cartOf([["apple", 3]], "SAVE10");
    await app.land("setQuantity:apple,3", both);
    await totals(app, both);
  } },
  { name: "a declined promo keeps the promo that was applied", async run(app) {
    const one = cartOf([["apple", 2]], "ONEOFF");
    await opened(app, one);
    await cartPage(app);
    await applyCode(app, "SAVE99");
    await app.see("promo", "applying SAVE99…");
    await app.fail("applyPromo:SAVE99", "unknown code");
    await app.see("promo", "promo ONEOFF");
    await totals(app, one);
    await app.see("promo-error", "promo error: unknown code");
  } },
  { name: "a declined promo while a change is out: the change's answer gives the totals", async run(app) {
    await opened(app);
    await cartPage(app);
    await applyCode(app, "SAVE99");
    await onLine(app, "Apples", "plus");
    await app.fail("applyPromo:SAVE99", "unknown code");
    await updating(app);
    await app.land("setQuantity:apple,3", cartOf([["apple", 3]]));
    await app.see("promo", "no promo");
    await totals(app, cartOf([["apple", 3]]));
  } },
  { name: "remove-promo declined after a change was accepted: the promo comes back with the server's totals", async run(app) {
    await opened(app, cartOf([["apple", 2]], "SAVE10"));
    await cartPage(app);
    await app.click("remove-promo");
    await onLine(app, "Apples", "plus");
    const a3 = cartOf([["apple", 3]], "SAVE10");
    await app.land("setQuantity:apple,3", a3);
    await app.see("promo", "no promo");
    await updating(app);
    await app.fail("removePromo:", "promo locked");
    await app.see("promo", "promo SAVE10");
    await totals(app, a3);
    await app.see("promo-error", "promo error: promo locked");
  } },
  { name: "a promo error is gone once a later promo is accepted", async run(app) {
    await opened(app);
    await cartPage(app);
    await applyCode(app, "SAVE99");
    await app.fail("applyPromo:SAVE99", "unknown code");
    await applyCode(app, "SAVE10");
    await app.land("applyPromo:SAVE10", cartOf([["apple", 2]], "SAVE10"));
    if (await app.exists("promo-error")) await app.notSee("promo-error", "unknown code");
  } },
  { name: "place-order is disabled while a promo is being applied", async run(app) {
    await opened(app);
    await cartPage(app);
    await applyCode(app, "SAVE10");
    await app.disabled("place-order", true);
    await app.fail("applyPromo:SAVE10", "expired");
    await app.disabled("place-order", false);
  } },

  // ---- placing the order
  { name: "while the order is placed, nothing can change the cart, on any page", async run(app) {
    await opened(app, cartOf([["apple", 2]], "SAVE10"));
    await cartPage(app);
    await app.click("place-order");
    await noChanges(app);
    await app.click("tab-shop");
    await app.land("fetchProducts:fruit", FRUIT);
    await noChanges(app);
    await ordersPage(app);
    await selectOrder(app);
    await noChanges(app);
  } },
  { name: "after an order, the shop adds to an empty cart", async run(app) {
    await opened(app);
    await cartPage(app);
    await app.click("place-order");
    await app.land("placeOrder:", { id: 43, total: CART.total });
    await app.click("tab-shop");
    await app.land("fetchProducts:fruit", FRUIT);
    await app.rows("product", fruitRows(0, 0));
    await addOne(app, "Apples");
    await app.inAir("setQuantity:apple,1");
    await app.eq("cart-count", "cart (1)");
  } },
  { name: "a declined order leaves the cart as it was, ready to order again", async run(app) {
    await opened(app);
    await cartPage(app);
    await app.click("place-order");
    await app.fail("placeOrder:", "card declined");
    await app.rows("line", lineRows(CART));
    await totals(app, CART);
    await app.disabled("place-order", false);
    await onLine(app, "Apples", "plus");
    await app.inAir("setQuantity:apple,3");
  } },
  { name: "an order error is gone once a later order is accepted", async run(app) {
    await opened(app);
    await cartPage(app);
    await app.click("place-order");
    await app.fail("placeOrder:", "card declined");
    await app.click("place-order");
    await app.land("placeOrder:", { id: 43, total: CART.total });
    if (await app.exists("order-error")) await app.notSee("order-error", "card declined");
    await app.see("order-status", "order #43 placed · $4.00");
  } },
  { name: "place-order is disabled with an empty cart", async run(app) {
    await opened(app, EMPTY);
    await cartPage(app);
    await app.see("empty", "your cart is empty");
    await app.disabled("place-order", true);
  } },
  { name: "the orders page shows a new order when it opens", async run(app) {
    await opened(app);
    await cartPage(app);
    await app.click("place-order");
    await app.land("placeOrder:", { id: 43, total: CART.total });
    await app.click("tab-orders");
    const list = [{ id: 43, items: 2, total: 400, status: "placed" }, ...ORDERS];
    await app.land("fetchOrders:", list);
    await app.rows("order", list.map(orderRow));
  } },

  // ---- orders
  { name: "another order: loading at once, or the old detail kept whole with loading, then its lines", async run(app) {
    await opened(app);
    await ordersPage(app);
    await selectOrder(app, O42);
    await selectAnotherOrder(app, 41, 42, orderLineRows(O42));
    await app.land("fetchOrder:41", O41);
    await app.see("order-detail", "order #41", "cancelled");
    await app.rows("order-line", orderLineRows(O41));
  } },
  { name: "an order's lines that land after another order was selected never show", async run(app) {
    await opened(app);
    await ordersPage(app);
    await app.clickText("order", "#42 ");
    await app.clickText("order", "#41 ");
    await app.land("fetchOrder:41", O41);
    await app.land("fetchOrder:42", O42);
    await app.see("order-detail", "order #41");
    await app.rows("order-line", orderLineRows(O41));
  } },
  { name: "a cancelled order has no cancel button; an accepted cancel stays", async run(app) {
    await opened(app);
    await ordersPage(app);
    await selectOrder(app, O41);
    if (await app.exists("cancel")) throw new Error("a cancelled order shows a cancel button");
    await selectOrder(app, O42);
    await app.click("cancel");
    await app.land("cancelOrder:42", { id: 42, status: "cancelled" });
    await app.rows("order", [orderRow({ ...ORDERS[0], status: "cancelled" }), ORDER_ROWS[1]]);
    await app.see("order-detail", "cancelled");
    if (await app.exists("cancel")) throw new Error("the cancelled order still shows a cancel button");
  } },
  { name: "a cancel declined after another order was selected: its row goes back, its error doesn't show there", async run(app) {
    await opened(app);
    await ordersPage(app);
    await selectOrder(app, O42);
    await app.click("cancel");
    await app.clickText("order", "#41 ");
    if ((await app.pending()).includes("fetchOrder:41")) await app.land("fetchOrder:41", O41);
    await app.fail("cancelOrder:42", "already shipped");
    await app.rows("order", ORDER_ROWS);
    await app.see("order-detail", "order #41");
    await app.notSee("order-detail", "already shipped");
  } },
  { name: "reorder while a change to one of its lines is out: the badge counts both", async run(app) {
    const am = cartOf([["apple", 2], ["milk", 1]]);
    await opened(app, am);
    await cartPage(app);
    await onLine(app, "Milk", "plus");
    await ordersPage(app);
    await selectOrder(app);
    await app.click("reorder");
    await app.eq("cart-count", "cart (7)");
    await app.land("setQuantity:milk,2", cartOf([["apple", 2], ["milk", 2]]));
    await app.eq("cart-count", "cart (7)");
    const all = cartOf([["apple", 2], ["milk", 4], ["bread", 1]]);
    await app.land("reorder:42", all);
    await app.eq("cart-count", "cart (7)");
    await cartPage(app);
    await app.rows("line", lineRows(all));
    await totals(app, all);
  } },
  { name: "reorder declined after a later change was accepted: the cart is the change's answer", async run(app) {
    await opened(app);
    await ordersPage(app);
    await selectOrder(app);
    await app.click("reorder");
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await app.rows("line", ["Apples × 3 · $1.50", "Bread × 1 · $2.50", "Milk × 2 · $2.20"]);
    const a3 = cartOf([["apple", 3]]);
    await app.land("setQuantity:apple,3", a3);
    await app.rows("line", ["Apples × 3 · $1.50", "Bread × 1 · $2.50", "Milk × 2 · $2.20"]);
    await updating(app);
    await app.fail("reorder:42", "items unavailable");
    await app.rows("line", lineRows(a3));
    await totals(app, a3);
    await app.eq("cart-count", "cart (3)");
  } },
  { name: "a declined reorder shows its error in the detail; selecting another order clears it", async run(app) {
    await opened(app);
    await ordersPage(app);
    await selectOrder(app);
    await app.click("reorder");
    await app.fail("reorder:42", "items unavailable");
    await app.eq("cart-count", "cart (2)");
    await app.see("order-detail", "reorder error: items unavailable");
    await app.clickText("order", "#41 ");
    await app.notSee("order-detail", "items unavailable");
    if ((await app.pending()).includes("fetchOrder:41")) await app.land("fetchOrder:41", O41);
    await app.notSee("order-detail", "items unavailable");
  } },
  { name: "a reorder declined after the orders page was left: the cart goes back", async run(app) {
    await opened(app);
    await ordersPage(app);
    await selectOrder(app);
    await app.click("reorder");
    await cartPage(app);
    await app.rows("line", ["Apples × 2 · $1.00", "Bread × 1 · $2.50", "Milk × 2 · $2.20"]);
    await app.fail("reorder:42", "items unavailable");
    await app.rows("line", lineRows(CART));
    await totals(app, CART);
  } },
  { name: "applying the code that is already applied reads applying", async run(app) {
    await opened(app, cartOf([["apple", 2]], "SAVE10")); await cartPage(app);
    await applyCode(app, "SAVE10"); await updating(app);
    await app.see("promo", "applying SAVE10…");
  } },
  { name: "remove-promo out, then the same code applied again reads applying", async run(app) {
    await opened(app, cartOf([["apple", 2]], "SAVE10")); await cartPage(app);
    await app.click("remove-promo"); await app.see("promo", "no promo");
    await applyCode(app, "SAVE10");
    await app.see("promo", "applying SAVE10…");
  } },
  { name: "a code typed while another is applied survives its answer", async run(app) {
    await opened(app); await cartPage(app);
    await applyCode(app, "SAVE10"); await app.type("promo-input", "ONEOFF");
    await app.land("applyPromo:SAVE10", cartOf([["apple", 2]], "SAVE10"));
    await app.hasValue("promo-input", "ONEOFF");
  } },
]);
