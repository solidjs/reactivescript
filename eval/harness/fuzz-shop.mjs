// The shop's timing fuzzer (2026-12-28). No per-app tests: a seeded random session of user moves and backend answers
// (land or fail, in any order, also after the page that made the call was left) against a fake server that keeps the
// truth, checked by oracles every shop app must pass whatever the agent built. The brief is tasks/shop/brief-plain.md.
//
// Every frame:
// - totals: on the cart page, every amount shown without "updating" is the server's amount for the cart exactly as the
//   screen shows it (its lines and its promo line). The server's rule is known, so the oracle works it out from the
//   screen. While `promo` reads "applying …", no amount may show.
// - badge: on the cart page, `cart (n)` counts the lines' quantities.
// - duplicate line: no product shows in two lines.
// - place-order: while it is enabled, the cart shows lines, no amount says "updating", and no order is in the air.
// - placing: while an order is in the air, every button that changes the cart is disabled, on every page.
// - stock: on the shop page, a product whose `in cart` count has reached its stock has its `add` disabled.
// - two views: the selected order's status in the detail is its row's.
// Settled (nothing in the air, nothing queued), and at the end of a session:
// - the badge counts the server's cart (unless the cart's last load failed); the cart page shows the server's lines, promo and totals; the shop's
//   `in cart` counts are the server's; the products are the server's for the aisle chosen; the orders page shows the
//   server's orders.
// Allowances, the same for every arm:
// - S1 (brief: leaving a page discards it): an orders-page write (cancel) that answers after its page was left, or an
//   order placed while the orders page has its list, need not show until the page is opened again: that visit's orders
//   are not checked settled.
// - Two accepted writes to one line: settled, the server's last answer (Ryan, 2026-11-14).
// - Queued writes are fine (Ryan, 2026-12-22): a click whose write the app hasn't sent yet counts as in the air until
//   the app is idle for 300 ms.
// Usage: node harness/fuzz-shop.mjs <dir> [--seeds N] [--steps N] [--from S] [--json out.json] [--log]
// (--r9 and --r15 are accepted and ignored, so harness/grade.sh can pass its round flag.)
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "./build.mjs";
import { launch, serve } from "./driver.mjs";

const norm = s => (s ?? "").replace(/\s+/g, " ").trim();
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const AISLES = {
  fruit: [{ sku: "apple", name: "Apples", price: 50, stock: 6 }, { sku: "banana", name: "Bananas", price: 30, stock: 2 }],
  bakery: [{ sku: "bread", name: "Bread", price: 250, stock: 3 }, { sku: "bun", name: "Buns", price: 120, stock: 4 }],
  dairy: [{ sku: "milk", name: "Milk", price: 110, stock: 5 }, { sku: "eggs", name: "Eggs", price: 320, stock: 1 }],
};
const PRODUCTS = Object.values(AISLES).flat();
const bySku = Object.fromEntries(PRODUCTS.map(p => [p.sku, p]));
const byName = Object.fromEntries(PRODUCTS.map(p => [p.name, p]));
const PROMOS = { SAVE10: s => Math.round(s / 10), ONEOFF: s => Math.min(100, s) };
const CODES = ["SAVE10", "ONEOFF", "SAVE99"];
const WRITES = new Set(["setQuantity", "applyPromo", "removePromo", "placeOrder", "cancelOrder", "reorder"]);
const usd = c => `$${(c / 100).toFixed(2)}`;

/** the server's totals for lines [{sku, qty}] and a promo */
export function totalsOf(lines, promo) {
  const subtotal = lines.reduce((s, l) => s + bySku[l.sku].price * l.qty, 0);
  const discount = promo && PROMOS[promo] ? PROMOS[promo](subtotal) : 0;
  const delivery = subtotal === 0 || subtotal >= 2000 ? 0 : 300;
  return { subtotal, discount, delivery, total: subtotal - discount + delivery };
}
export function freshServer() {
  return {
    cart: [{ sku: "apple", qty: 2 }], promo: null,
    orders: [
      { id: 42, status: "placed", lines: [{ sku: "bread", qty: 1 }, { sku: "milk", qty: 2 }] },
      { id: 41, status: "cancelled", lines: [{ sku: "bread", qty: 1 }] },
    ],
    nextOrder: 43,
  };
}
const fullLine = l => ({ sku: l.sku, name: bySku[l.sku].name, price: bySku[l.sku].price, qty: l.qty });
const cartAnswer = srv => ({ lines: srv.cart.map(fullLine), promo: srv.promo, ...totalsOf(srv.cart, srv.promo) });
const orderRow = o => ({ id: o.id, items: o.lines.reduce((n, l) => n + l.qty, 0), total: totalsOf(o.lines, o.promo ?? null).total, status: o.status });

/** the answer the server gives `key` now, applying a write; `fail` = the server declines / the read fails */
export function answer(srv, key, fail) {
  if (fail) return { fail: true };
  const i = key.indexOf(":"); const name = key.slice(0, i); const a = key.slice(i + 1).split(",");
  switch (name) {
    case "fetchProducts": return { value: AISLES[a[0]] };
    case "fetchCart": return { value: cartAnswer(srv) };
    case "setQuantity": {
      const sku = a[0], qty = Number(a[1]); if (!bySku[sku] || qty > bySku[sku].stock || qty < 0) return { fail: true };
      const k = srv.cart.findIndex(l => l.sku === sku);
      if (qty === 0) { if (k >= 0) srv.cart.splice(k, 1); } else if (k >= 0) srv.cart[k].qty = qty; else srv.cart.push({ sku, qty });
      return { value: cartAnswer(srv) };
    }
    case "applyPromo": if (!PROMOS[a[0]]) return { fail: true }; srv.promo = a[0]; return { value: cartAnswer(srv) };
    case "removePromo": srv.promo = null; return { value: cartAnswer(srv) };
    case "placeOrder": {
      if (!srv.cart.length) return { fail: true };
      const o = { id: srv.nextOrder++, status: "placed", lines: srv.cart.map(l => ({ ...l })), promo: srv.promo };
      const { total } = totalsOf(srv.cart, srv.promo);
      srv.orders.unshift(o); srv.cart = []; srv.promo = null;
      return { value: { id: o.id, total } };
    }
    case "fetchOrders": return { value: srv.orders.map(orderRow) };
    case "fetchOrder": { const o = srv.orders.find(x => x.id === Number(a[0])); return o ? { value: { id: o.id, lines: o.lines.map(fullLine) } } : { fail: true }; }
    case "cancelOrder": { const o = srv.orders.find(x => x.id === Number(a[0])); if (!o || o.status !== "placed") return { fail: true }; o.status = "cancelled"; return { value: { id: o.id, status: "cancelled" } }; }
    case "reorder": {
      const o = srv.orders.find(x => x.id === Number(a[0])); if (!o) return { fail: true };
      const next = srv.cart.map(l => ({ ...l }));
      for (const l of o.lines) { const k = next.findIndex(x => x.sku === l.sku); if (k >= 0) next[k].qty += l.qty; else next.push({ ...l }); }
      if (next.some(l => l.qty > bySku[l.sku].stock)) return { fail: true };
      srv.cart = next; return { value: cartAnswer(srv) };
    }
    default: return { value: null };
  }
}

const LINE = /^(.*) × (\d+) · \$(\d+\.\d\d)$/;
const PRODUCT = /^(.*) · \$\d+\.\d\d · (\d+) left(?: · in cart: (\d+))?$/;
const CHANGERS = ["add", "plus", "minus", "remove", "apply", "remove-promo", "reorder"];

async function session(browser, url, seed, steps, log) {
  const r = rng(seed); const pick = xs => xs[Math.floor(r() * xs.length)];
  const page = await browser.newPage();
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  const settle = () => page.waitForTimeout(60);
  const sel = id => `[data-testid="${id}"]`;
  const srv = freshServer();
  const ui = { page: "shop", aisle: "fruit", visit: 0, ordersStale: false, cartFailed: false };
  const writeVisit = new Map();
  const settledCount = new Map();
  const trail = []; const found = [];
  const pending = () => page.evaluate(() => globalThis.__flights.pending());
  const exists = async id => (await page.locator(sel(id)).count()) > 0;
  const text = async id => (await exists(id)) ? norm(await page.locator(sel(id)).first().textContent()) : null;
  const items = async id => (await page.locator(sel(id)).allTextContents()).map(norm);
  const note = (kind, detail) => { if (!found.length) found.push({ seed, step: trail.length, kind, detail, trail: [...trail] }); };
  const track = async () => { for (const k of await pending()) { const n = k.slice(0, k.indexOf(":")); if (WRITES.has(n) && !writeVisit.has(k)) writeVisit.set(k, ui.visit); } };
  // nothing in the air, and nothing sent within 300 ms (a queued write goes out once the one before it is answered)
  const idle = async () => { if ((await pending()).length) return false; await page.waitForTimeout(300); return (await pending()).length === 0; };

  async function cartShown() {
    const lines = (await items("line")).map(t => { const m = t.match(LINE); return m ? { name: m[1], qty: Number(m[2]), amount: m[3], text: t } : { text: t, bad: true }; });
    return lines;
  }
  const promoShown = t => { if (t == null) return undefined; if (/applying/.test(t)) return "applying"; const m = t.match(/promo (\S+)/); return m && !/^no promo/.test(t) ? m[1] : null; };

  async function everyFrame(settled) {
    const air = await pending();
    const placing = air.includes("placeOrder:");
    if (placing) for (const id of CHANGERS) {
      const l = page.locator(sel(id));
      for (let k = 0; k < await l.count(); k++) if (!(await l.nth(k).isDisabled())) { note("placing", `an order is in the air and a [${id}] is enabled on the ${ui.page} page`); break; }
    }
    const badge = await text("cart-count");
    const badgeN = Number(badge?.match(/^cart \((\d+)\)$/)?.[1] ?? NaN);
    const serverN = srv.cart.reduce((n, l) => n + l.qty, 0);
    if (settled && !ui.cartFailed && badge != null && badgeN !== serverN) note("settled: badge", `reads "${badge}", the server's cart holds ${serverN}`);

    if (ui.page === "cart") {
      const lines = await cartShown();
      if (lines.some(l => l.bad)) { if (lines.length) note("line", `a line reads "${lines.find(l => l.bad).text}"`); return; }
      const names = lines.map(l => l.name);
      if (new Set(names).size !== names.length) note("duplicate line", JSON.stringify(names));
      for (const l of lines) { const p = byName[l.name]; if (p && usd(p.price * l.qty).slice(1) !== l.amount) note("line", `"${l.text}"`); }
      if ((await exists("line")) || (await exists("empty"))) {
        if (!Number.isNaN(badgeN) && badgeN !== lines.reduce((n, l) => n + l.qty, 0)) note("badge", `reads "${badge}", the lines hold ${lines.reduce((n, l) => n + l.qty, 0)}`);
        const promoT = await text("promo"); const promo = promoShown(promoT);
        const amounts = {};
        for (const id of ["subtotal", "discount", "delivery", "total"]) { const t = await text(id); if (t != null && !/updating/.test(t)) { const m = t.match(/\$(\d+\.\d\d)/); if (m) amounts[id] = m[1]; } }
        const shown = Object.keys(amounts);
        if (shown.length && promo === "applying") note("totals", `promo reads "${promoT}" and ${shown.map(k => `${k} ${amounts[k]}`).join(", ")} show(s) without "updating"`);
        else if (shown.length && promo !== undefined && lines.every(l => byName[l.name])) {
          const want = totalsOf(lines.map(l => ({ sku: byName[l.name].sku, qty: l.qty })), promo);
          for (const k of shown) if (usd(want[k]).slice(1) !== amounts[k]) { note("totals", `${k} reads $${amounts[k]}; for the cart on screen (${names.map((n, i) => `${n} × ${lines[i].qty}`).join(", ") || "empty"}, ${promo ?? "no promo"}) the server says ${usd(want[k])}`); break; }
        }
        if (await page.locator(sel("place-order")).first().isVisible() && !(await page.locator(sel("place-order")).first().isDisabled())) {
          const upd = (await Promise.all(["subtotal", "discount", "delivery", "total"].map(text))).some(t => t != null && /updating/.test(t));
          if (!lines.length || upd || placing || promo === "applying") note("place-order", `enabled with ${lines.length} line(s)${upd ? ", amounts updating" : ""}${placing ? ", an order in the air" : ""}${promo === "applying" ? ", a promo being applied" : ""}`);
        }
        if (settled && !ui.cartFailed) {
          const want = srv.cart.map(l => `${bySku[l.sku].name} × ${l.qty}`), got = lines.map(l => `${l.name} × ${l.qty}`);
          if (JSON.stringify(want) !== JSON.stringify(got)) note("settled: cart", `shows ${JSON.stringify(got)}, server ${JSON.stringify(want)}`);
          else if (promo !== srv.promo) note("settled: promo", `reads "${promoT}", server ${srv.promo ?? "no promo"}`);
          else { const t = totalsOf(srv.cart, srv.promo); if (!amounts.total || amounts.total !== usd(t.total).slice(1)) note("settled: totals", `total reads "${await text("total")}", server ${usd(t.total)}`); }
        }
      }
    } else if (ui.page === "shop") {
      const rows = (await items("product")).map(t => t.match(PRODUCT)).filter(Boolean);
      for (const m of rows) {
        const p = byName[m[1]], q = Number(m[3] ?? 0); if (!p) continue;
        if (q >= p.stock) {
          const b = page.locator(sel("product"), { hasText: new RegExp(`^\\s*${m[1]} `) }).first().locator(`xpath=ancestor::*[count(.//*[@data-testid="product"]) = 1][1]`).locator(sel("add"));
          if (await b.count() && !(await b.first().isDisabled())) note("stock", `${m[1]} shows ${q} in cart of ${p.stock} and its add is enabled`);
        }
      }
      if (settled && !ui.cartFailed && rows.length && !/loading|error/.test((await text("products")) ?? "")) {
        const want = AISLES[ui.aisle].map(p => { const l = srv.cart.find(x => x.sku === p.sku); return `${p.name}${l ? ` · in cart: ${l.qty}` : ""}`; });
        const got = rows.map(m => `${m[1]}${m[3] ? ` · in cart: ${m[3]}` : ""}`);
        if (JSON.stringify(want) !== JSON.stringify(got)) note("settled: shop", `shows ${JSON.stringify(got)}, server ${JSON.stringify(want)}`);
      }
    } else {
      const rows = await items("order");
      const detail = await text("order-detail");
      const id = Number(detail?.match(/order #(\d+)/)?.[1] ?? NaN);
      if (!Number.isNaN(id)) {
        const row = rows.find(t => t.startsWith(`#${id} `));
        const st = row?.match(/· (placed|cancelled)$/)?.[1];
        const dst = detail.replace(/order #\d+/, "").match(/\b(placed|cancelled)\b/)?.[1];
        if (st && dst && st !== dst) note("two views", `order #${id}'s row says ${st}, its detail ${dst}`);
      }
      if (settled && !ui.ordersStale && rows.length && !/loading|error/.test((await text("orders")) ?? "")) {
        const want = srv.orders.map(o => { const x = orderRow(o); return `#${x.id} · ${x.items} items · ${usd(x.total)} · ${x.status}`; });
        if (JSON.stringify(want) !== JSON.stringify(rows)) note("settled: orders", `shows ${JSON.stringify(rows)}, server ${JSON.stringify(want)}`);
      }
    }
  }

  async function answerOne(keys) {
    const key = pick(keys); const name = key.slice(0, key.indexOf(":"));
    const fail = r() < (WRITES.has(name) ? 0.25 : 0.1);
    const times = Math.max(1, (await page.evaluate(k => globalThis.__flights.asked().filter(x => x === k).length, key)) - (settledCount.get(key) ?? 0));
    settledCount.set(key, (settledCount.get(key) ?? 0) + times);
    let a; for (let t = 0; t < times; t++) { const x = answer(srv, key, fail); if (!a || a.fail) a = x; }
    if (!a.fail && name === "cancelOrder" && writeVisit.get(key) !== ui.visit) ui.ordersStale = true;   // S1
    if (!a.fail && name === "placeOrder" && ui.page === "orders") ui.ordersStale = true;                 // S1
    if (name === "fetchCart") ui.cartFailed = !!a.fail;
    writeVisit.delete(key);
    trail.push(`${a.fail ? "fail" : "land"} ${key}`);
    await page.evaluate(([k, a]) => a.fail ? globalThis.__flights.fail(k, "declined") : globalThis.__flights.land(k, a.value), [key, a]);
    await settle();
  }

  async function move() {
    const opts = [];
    const click = async (id, nth = 0) => { await page.locator(sel(id)).nth(nth).click({ timeout: 2000 }); };
    const enabled = async id => { const l = page.locator(sel(id)); const ks = []; for (let k = 0; k < await l.count(); k++) if (!(await l.nth(k).isDisabled())) ks.push(k); return ks; };
    if (ui.page === "shop") {
      if ((await enabled("add")).length) opts.push(["add", 8]);
      opts.push(["aisle", 2]);
      if (await exists("retry")) opts.push(["retry", 2]);
    } else if (ui.page === "cart") {
      for (const b of ["plus", "minus", "remove"]) if ((await enabled(b)).length) opts.push([b, b === "remove" ? 2 : 4]);
      if ((await enabled("apply")).length) opts.push(["apply", 2]);
      if ((await enabled("remove-promo")).length) opts.push(["remove-promo", 1]);
      if ((await enabled("place-order")).length) opts.push(["place-order", 1]);
      if (await exists("retry-cart")) opts.push(["retry-cart", 2]);
    } else {
      if (await exists("order")) opts.push(["select", 3]);
      if ((await enabled("cancel")).length) opts.push(["cancel", 2]);
      if ((await enabled("reorder")).length) opts.push(["reorder", 2]);
    }
    for (const t of ["shop", "cart", "orders"]) if (t !== ui.page) opts.push([`tab-${t}`, 1]);
    const total = opts.reduce((s, [, w]) => s + w, 0); let x = r() * total, choice = opts[0][0];
    for (const [k, w] of opts) { if ((x -= w) < 0) { choice = k; break; } }
    switch (choice) {
      case "add": case "plus": case "minus": case "remove": case "cancel": case "reorder": {
        const ks = await enabled(choice); if (!ks.length) return; const k = pick(ks);
        const anchor = choice === "add" ? "product" : choice === "cancel" || choice === "reorder" ? "order-detail" : "line";
        const owner = anchor === "order-detail" ? "" : norm(await page.locator(sel(choice)).nth(k).locator(`xpath=ancestor::*[count(.//*[@data-testid="${anchor}"]) = 1][1]`).locator(sel(anchor)).first().textContent().catch(() => "?")).split(" ")[0];
        trail.push(`${choice} ${owner}`.trim()); await click(choice, k); break;
      }
      case "aisle": { const a = pick(Object.keys(AISLES)); trail.push(`aisle ${a}`); await click(`aisle-${a}`); ui.aisle = a; break; }
      case "apply": { const c = pick(CODES); trail.push(`apply ${c}`); await page.locator(sel("promo-input")).first().fill(c, { timeout: 2000 }); await click("apply"); break; }
      case "select": { const rows = await items("order"); const t = pick(rows); const id = t.match(/^#(\d+)/)?.[1]; trail.push(`select #${id}`); await page.locator(sel("order"), { hasText: new RegExp(`^\\s*#${id} `) }).first().click({ timeout: 2000 }); break; }
      default:
        if (choice.startsWith("tab-")) {
          trail.push(choice); await click(choice); const p = choice.slice(4);
          if (p !== ui.page) { if (p === "shop") ui.aisle = "fruit"; if (p === "orders") ui.ordersStale = false; ui.page = p; ui.visit++; }
        } else { trail.push(choice); await click(choice); }
    }
    await settle();
  }

  try {
    await page.goto(url); await page.waitForFunction(() => globalThis.__flights !== undefined, null, { timeout: 5000 }).catch(() => {});
    await settle();
    for (let s = 0; s < steps && !found.length; s++) {
      await track();
      const keys = await pending();
      if (keys.length && r() < 0.4) await answerOne(keys); else await move().catch(e => { trail.push(`(move failed: ${e.message.split("\n")[0].slice(0, 80)})`); });
      await track();
      await everyFrame(r() < 0.3 ? await idle() : false);
    }
    for (let guard = 0; !found.length && guard < 200; guard++) {
      await track();
      const keys = await pending();
      if (!keys.length) { if (await idle()) break; continue; }
      await answerOne(keys); await track(); await everyFrame(false);
    }
    if (!found.length) {
      // at rest: look at every page
      await everyFrame(true);
      for (const t of ["cart", "shop", "orders"]) {
        if (found.length) break;
        if (t === ui.page) continue;
        trail.push(`tab-${t}`); await page.locator(sel(`tab-${t}`)).first().click({ timeout: 2000 }).catch(() => {}); ui.page = t; ui.visit++; ui.ordersStale = false; if (t === "shop") ui.aisle = "fruit";
        await settle();
        for (let guard = 0; guard < 20; guard++) { const keys = await pending(); if (!keys.length) break; for (const k of keys) { const a = answer(srv, k, false); trail.push(`land ${k}`); await page.evaluate(([k, v]) => globalThis.__flights.land(k, v), [k, a.value]); } await settle(); }
        await everyFrame(await idle());
      }
    }
    if (errors.length && !found.length) note("page error", errors[0].slice(0, 120));
  } finally { await page.close(); }
  if (log) console.log(`seed ${seed}: ${trail.join(" ; ")}`);
  return found.slice(0, 1);
}

export async function fuzz(dir, { seeds = 20, steps = 30, from = 1, log = false } = {}) {
  const b = await build(dir);
  if (!b.ok) return { dir, build: false, seeds, violations: [] };
  const server = await serve(b.dist); let browser = await launch();
  const violations = [];
  try {
    for (let s = from; s < from + seeds; s++) {
      try { let t; violations.push(...await Promise.race([session(browser, server.url, s, steps, log), new Promise((_, rej) => { t = setTimeout(() => rej(new Error("session timed out (120 s): the page hangs")), 120000); })]).finally(() => clearTimeout(t))); }
      catch (e) { violations.push({ seed: s, step: -1, kind: "page crash", detail: e.message.split("\n")[0].slice(0, 120), trail: [] }); await browser.close().catch(() => {}); browser = await launch(); }
    }
  } finally { await browser.close(); server.close(); }
  return { dir, build: true, seeds, violations };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const res = await fuzz(path.resolve(a[0]), { seeds: Number(opt("--seeds", 20)), steps: Number(opt("--steps", 30)), from: Number(opt("--from", 1)), log: a.includes("--log") });
  console.log(`${path.basename(res.dir)}: ${res.build ? `${res.violations.length}/${res.seeds} seeds found a hole` : "build failed"}`);
  for (const v of res.violations) console.log(`  seed ${v.seed} step ${v.step}: ${v.kind}: ${v.detail}\n    ${v.trail.join(" ; ")}`);
  if (opt("--json")) writeFileSync(opt("--json"), JSON.stringify(res, null, 2) + "\n");
}
