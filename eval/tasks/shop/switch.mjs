// What the brief leaves open (tasks/ux-principles.md). Never shown to the agent.
// - Choosing another aisle: `loading` at once, or the previous aisle's whole list kept with `loading` in `products`.
// - Selecting another order: `loading order` at once, or the previous order's whole detail kept with `loading` in it.
// A hold with no sign fails, and so does a mix of the two.

/** choose `aisle` while `was` (product rows) shows; true when the previous list was kept */
export async function chooseAisle(app, aisle, was) {
  await app.click(`aisle-${aisle}`);
  const rows = await app.items("product"), t = await app.text("products") ?? "";
  if (!rows.length) { if (!t.includes("loading")) throw new Error(`after choosing ${aisle}, [products] shows "${t}" (no products and no loading)`); return false; }
  if (JSON.stringify(rows) !== JSON.stringify(was)) throw new Error(`after choosing ${aisle}, [products] shows neither loading nor the previous list whole: ${JSON.stringify(rows)}`);
  if (!t.includes("loading")) throw new Error(`after choosing ${aisle}, [products] still shows the previous list and nothing says ${aisle} is loading`);
  return true;
}
/** select order `id` while the detail shows order `was` (its "order #<id>" and line rows); true when it was kept */
export async function selectAnotherOrder(app, id, was, wasLines) {
  await app.clickText("order", `#${id} `);
  const t = await app.text("order-detail") ?? "";
  if (!t.includes(`order #${was}`)) {
    if (!t.includes("loading order")) throw new Error(`after selecting #${id}, [order-detail] shows "${t}" (neither loading order nor order #${was})`);
    return false;
  }
  const lines = await app.items("order-line");
  if (JSON.stringify(lines) !== JSON.stringify(wasLines)) throw new Error(`the detail still shows order #${was}, but not whole: ${JSON.stringify(lines)}`);
  if (!/loading/.test(t)) throw new Error(`the detail still shows order #${was} and nothing says that #${id} is loading: "${t}"`);
  return true;
}
