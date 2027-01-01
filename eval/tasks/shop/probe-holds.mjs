// Hold probes (Ryan 2026-11-25, every arm): a promo accepted while an earlier change is out may keep saying it is being
// applied, with the totals still `updating`, until that change is answered, as long as everything then lands together.
import { addOne, applyCode, cartOf, cartPage, lineRows, onLine, opened, totals, updating, withServer } from "./fixtures.mjs";
export default withServer([
  { name: "HOLD a promo answered before a change made earlier: the line keeps its change, the totals wait", async run(app) {
    await opened(app);
    await cartPage(app);
    await onLine(app, "Apples", "plus");
    await applyCode(app, "SAVE10");
    await app.land("applyPromo:SAVE10", cartOf([["apple", 2]], "SAVE10"));
    await app.rows("line", ["Apples × 3 · $1.50"]);
    await app.see("promo", "SAVE10");
    await updating(app);
    await app.disabled("place-order", true);
    const both = cartOf([["apple", 3]], "SAVE10");
    await app.land("setQuantity:apple,3", both);
    await app.see("promo", "promo SAVE10");
    await app.rows("line", lineRows(both));
    await totals(app, both);
    await app.disabled("place-order", false);
  } },
]);
