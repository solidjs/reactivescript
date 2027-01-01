// Serial probe (Ryan 2026-12-22, every arm): an app may queue its cart changes and send each once the one before it is
// answered. It must still show every change at once and end on the server's cart. An app that passes is excused the
// hidden tests marked [serial].
import { applyCode, cartOf, cartPage, lineRows, onLine, opened, totals, updating, withServer } from "./fixtures.mjs";
export default withServer([
  { name: "SERIAL two changes, the first accepted, then the second", async run(app) {
    await opened(app, cartOf([["apple", 2], ["banana", 1]]));
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await onLine(app, "Bananas", "plus");
    await app.rows("line", lineRows(cartOf([["apple", 3], ["banana", 2]])));
    await app.land("setQuantity:apple,3", cartOf([["apple", 3], ["banana", 1]]));
    await app.rows("line", lineRows(cartOf([["apple", 3], ["banana", 2]])));
    await updating(app);
    const both = cartOf([["apple", 3], ["banana", 2]]);
    await app.land("setQuantity:banana,2", both);
    await app.rows("line", lineRows(both));
    await totals(app, both);
  } },
  { name: "SERIAL two changes, the first declined, the second accepted", async run(app) {
    await opened(app, cartOf([["apple", 2], ["banana", 1]]));
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await onLine(app, "Bananas", "plus");
    await app.fail("setQuantity:apple,3", "out of stock");
    const b2 = cartOf([["apple", 2], ["banana", 2]]);
    await app.land("setQuantity:banana,2", b2);
    await app.rows("line", lineRows(b2));
    await totals(app, b2);
  } },
  { name: "SERIAL a promo after a change", async run(app) {
    await opened(app);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await applyCode(app, "SAVE10");
    await app.land("setQuantity:apple,3", cartOf([["apple", 3]]));
    await updating(app);
    const both = cartOf([["apple", 3]], "SAVE10");
    await app.land("applyPromo:SAVE10", both);
    await app.rows("line", lineRows(both));
    await app.see("promo", "promo SAVE10");
    await totals(app, both);
  } },
]);
