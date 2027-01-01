# Corner shop

Build a grocery shop: three pages behind a row of tabs. The shop page lists products by aisle and adds them to the
cart; the cart page changes quantities, takes a promo code and places the order; the orders page lists past orders,
cancels them and orders one again. A cart badge is on every page.

This is production code: it ships to real users on real networks. Build it the way you would for that.

## The API (`src/api.js`, given; do not change it)

Money is in cents everywhere (`450` is $4.50).

Products:

- `fetchProducts(aisle: "fruit" | "bakery" | "dairy"): Promise<{ sku: string; name: string; price: number; stock: number }[]>`:
  the aisle's products, in order. `stock` is how many can be in a cart at most. May reject with an `Error`.

The cart is kept on the server. Every call that changes it answers the whole cart after the change (`Cart`,
below). The server handles cart changes one at a time, not always in the order they were sent, and its answers arrive in
the order it handled them.

```ts
type Cart = {
  lines: { sku: string; name: string; price: number; qty: number }[]; // in the order they were first added
  promo: string | null;                                                  // the applied code, if any
  subtotal: number; discount: number; delivery: number; total: number;   // worked out by the server
};
```

- `fetchCart(): Promise<Cart>`. May reject with an `Error`.
- `setQuantity(sku: string, qty: number): Promise<Cart>`: sets the product's quantity in the cart; `0` takes it out, and
  a product not in the cart yet is added at the end. May reject with an `Error` (the server declined).
- `applyPromo(code: string): Promise<Cart>`: applies a promo code. Only the server knows what a code is worth. May reject
  with an `Error` (the server declined).
- `removePromo(): Promise<Cart>`. May reject with an `Error`.
- `placeOrder(): Promise<{ id: number; total: number }>`: orders the cart as the server has it, then empties it on the
  server. May reject with an `Error` (the server declined).

Orders:

- `fetchOrders(): Promise<{ id: number; items: number; total: number; status: "placed" | "cancelled" }[]>`: most
  recent first. `items` counts the units ordered. May reject with an `Error`.
- `fetchOrder(id: number): Promise<{ id: number; lines: { sku: string; name: string; price: number; qty: number }[] }>`:
  May reject with an `Error`.
- `cancelOrder(id: number): Promise<{ id: number; status: "cancelled" }>`. May reject with an `Error`.
- `reorder(id: number): Promise<Cart>`: adds the order's lines to the cart (adding to the quantities already there).
  May reject with an `Error`.

## What the app must do

Elements the tests look for carry these `data-testid`s. Text in quotes must appear exactly as written. An amount is
written `$` and the cents as dollars with two decimals: `$4.50`, `$12.00`.

### Tabs and the cart badge

1. Three buttons, `tab-shop`, `tab-cart` and `tab-orders`, always on screen. The app opens on the shop page.
2. Only the open page is on screen. Leaving the shop or orders page discards it: opening it again starts it as it starts
   when the app opens (it loads again, nothing selected, inputs at their starting values).
3. **The cart belongs to the whole app.** It is loaded with `fetchCart()` when the app opens, not each time a page opens.
   Switching pages keeps it as it is, changes still waiting for the server included. Every page shows the same cart.
4. `cart-count`, always on screen, reads `cart (<n>)`, where `<n>` adds up the quantities of the cart as shown. While
   the cart loads, or if it failed, it reads `cart`.

### The cart's changes

Every change below shows on every page straight away: the badge, the shop's `in cart` counts and the cart page's lines
follow at once.

- If the server declines a change, what it changed goes back, and `change-error`, on whichever page is open, shows
  `change error: <message>`.
- A declined change's error shows from the decline on. Once a quantity change (an add, `+`, `−` or `remove`) made after
  that decline is accepted, the error is gone; if that change is declined, its error shows instead. Until that change
  is answered, the old error may stay or go. Promo, order and reorder answers don't touch `change-error`.
- While the cart has not loaded, nothing can change it: every button that would is disabled.

### The shop page

1. **Aisles.** Three buttons, `aisle-fruit`, `aisle-bakery` and `aisle-dairy`. The aisle starts as `fruit`.
2. **Products**, `products`, from `fetchProducts(aisle)`.
   - The first time, while it loads: `loading`. When another aisle is chosen, either show that at once, or keep the
     previous aisle's whole list until the new one is ready, with the word `loading` in `products` meanwhile. If it
     fails: `error: <message>` and a button `retry` that asks again; after it is clicked, `products` shows `loading`.
   - Then one row per product, `data-testid="product"`, reading `<name> · $<price> · <stock> left`, followed by
     ` · in cart: <qty>` when the cart as shown holds it (`Apples · $0.50 · 6 left · in cart: 2`).
3. **Adding.** Each product has a button `add` next to it. Clicking it adds one: it calls `setQuantity(sku, qty)` with
   the quantity as shown plus one. `add` is disabled while the cart as shown holds `stock` of it.

### The cart page

1. If the cart is loading: `loading cart`. If it failed: `cart error: <message>` and a button `retry-cart` that asks
   `fetchCart()` again; after it is clicked, the page shows `loading cart`.
2. **Lines.** One row per line, `data-testid="line"`, in the cart's order, reading `<name> × <qty> · $<price × qty>`
   (`Apples × 2 · $1.00`), each with buttons `minus`, `plus` and `remove` next to it. With no lines: `empty`, reading
   `your cart is empty`.
   - `plus` and `minus` call `setQuantity(sku, qty)` with the quantity as shown plus or minus one; `remove` with `0`.
     A line whose quantity reaches 0 goes away. (The server declines a quantity above the product's stock.)
3. **Totals.** Four elements: `subtotal`, `discount`, `delivery`, `total`, reading `subtotal $<n>`, `discount -$<n>`,
   `delivery $<n>` and `total $<n>` (`discount` only while a promo is applied). These are the server's numbers. Every
   amount shown must be the server's amount for the cart exactly as it is on screen. While the cart on screen has a
   change the server hasn't answered, each of the four either reads `updating…` in place of its amount, or keeps its
   previous amount with the word `updating` beside it.
4. **Promo code.** A text input `promo-input` and a button `apply`. Clicking `apply` while `promo-input` holds a code
   calls `applyPromo(code)`. Until it is answered, `promo` reads `applying <code>…` and the totals are `updating`.
   - Accepted: `promo` reads `promo <code>` with a button `remove-promo` next to it, and the input empties, unless a
     different code has been typed into it meanwhile: that newer code stays.
   - Declined: `promo-error` shows `promo error: <message>`, and the input keeps the code.
   - `remove-promo` takes the promo away straight away (`promo` reads `no promo`, and the totals are `updating`) and
     calls `removePromo()`. Declined: the promo comes back and `promo-error` shows `promo error: <message>`.
   - With no promo applied and none being applied, `promo` reads `no promo`. A promo error goes away as a change's
     error does, with a later `apply` or `remove-promo`.
5. **Placing the order.** A button `place-order`. It is enabled only while the cart has lines, every amount shown is
   known (nothing `updating`) and no order is being placed. Clicking it calls `placeOrder()`. Until it is answered,
   `order-status` reads `placing order…` and nothing can change the cart (every button that would is disabled, on every
   page).
   - Accepted: the cart is empty (`cart (0)`, `your cart is empty`), and `order-status` reads
     `order #<id> placed · $<total>`.
   - Declined: the cart stays as it was, and `order-error` shows `order error: <message>`. It goes away as a change's
     error does, with a later order.

### The orders page

1. **List**, `orders`, from `fetchOrders()`, asked when the page opens: `loading orders` while it loads,
   `orders error: <message>` if it fails, then one row per order, `data-testid="order"`, reading
   `#<id> · <items> items · $<total> · <status>` (`#41 · 3 items · $7.50 · placed`).
2. **Selecting.** Clicking an `order` selects it. The detail, `order-detail`, shows `select an order` while nothing is
   selected. While an order is selected it shows `order #<id>` and its status, `placed` or `cancelled`, as shown.
   - Its lines, from `fetchOrder(id)`: one row per line, `data-testid="order-line"`, reading `<name> × <qty>`. The first
     time, while they load: `loading order`. When another order is selected, either show that at once, or keep the
     previous order's whole detail until the new one is ready, with the word `loading` in `order-detail` meanwhile. If
     it fails: `order error: <message>`.
3. **Cancelling.** While the selected order is `placed`, a button `cancel`. Clicking it shows `cancelled` in its row and
   the detail straight away and calls `cancelOrder(id)`. Declined: both go back to `placed`, and the detail shows
   `cancel error: <message>`. Accepted: they stay `cancelled`.
4. **Ordering again.** Once the selected order's lines are on screen, a button `reorder`. Clicking it adds those lines
   to the cart straight away (the badge counts them, and the cart page shows them) and calls `reorder(id)`. Declined:
   the cart goes back and the detail shows `reorder error: <message>`. Accepted: the cart is the server's answer.
5. A cancel or reorder error goes away as a change's error does, with a later cancel or reorder. Both errors are cleared
   when another order is selected: they never show beside another order.
