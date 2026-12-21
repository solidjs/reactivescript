// The board's starting data and the moves the tests share.
export const TODO = [{ id: 1, title: "Write spec", done: 0, total: 2 }, { id: 2, title: "Fix login", done: 1, total: 3 }];
export const DOING = [{ id: 3, title: "Review PR", done: 2, total: 2 }, { id: 4, title: "Deploy", done: 0, total: 1 }];
export const DONE = [{ id: 5, title: "Kickoff", done: 3, total: 3 }];
export const card = c => `#${c.id} ${c.title} · ${c.done}/${c.total}`;
export const TODO_ROWS = TODO.map(card), DOING_ROWS = DOING.map(card), DONE_ROWS = DONE.map(card);
/** a third card in Doing, for the work-in-progress limit */
export const DOING3 = [...DOING, { id: 6, title: "Write docs", done: 0, total: 0 }];

/** the three columns loaded */
export async function loaded(app, todo = TODO, doing = DOING, done = DONE) {
  await app.land("fetchCards:todo", todo);
  await app.land("fetchCards:doing", doing);
  await app.land("fetchCards:done", done);
}
/** click a move button (left, right, up, down) beside card `id` */
export async function move(app, id, dir) { await app.clickNear("card", `#${id} `, dir); }

// The checklist of card 2 ("Fix login", 1/3)
export const L2 = [{ id: 21, text: "repro", done: true }, { id: 22, text: "patch", done: false }, { id: 23, text: "test", done: false }];
export const L2_ROWS = ["[x] repro", "[ ] patch", "[ ] test"];
/** the board loaded and card `id` selected */
export async function selected(app, id = 2) { await loaded(app); await app.clickText("card", `#${id} `); }
/** the board loaded, card 2 selected and its checklist loaded */
export async function withChecklist(app) { await selected(app, 2); await app.land("fetchChecklist:2", L2); }
/** click the toggle beside the item whose text is `text` */
export async function toggle(app, text) { await app.clickNear("item", (await app.nearCount("item", `[x] ${text}`, "toggle")) ? `[x] ${text}` : `[ ] ${text}`, "toggle"); }
/** type a title into title-input and click rename */
export async function rename(app, title) { await app.type("title-input", title); await app.click("rename"); }
/** type a title into new-card and click add-card */
export async function addCard(app, title) { await app.type("new-card", title); await app.click("add-card"); }
/** type text into item-input and click add-item */
export async function addItem(app, text) { await app.type("item-input", text); await app.click("add-item"); }

// The archive
export const ARCHIVED = [{ id: 8, title: "Old idea" }, { id: 9, title: "Spike" }];
export const ARCHIVED_ROWS = ["#8 Old idea", "#9 Spike"];
/** open the archive tab and land its list */
export async function archive(app, list = ARCHIVED) { await app.click("tab-archive"); await app.land("fetchArchived:", list); }

// The server's answers to re-asks (board v2, 2026-12-05). An app may re-ask the columns, the checklist or the archive
// after any write, accepted or declined. After a decline, the tests answer each re-ask that decline started with what
// the server last said for it (a decline changes nothing there). Between the decline and those answers the screen must
// stay as it was before the decline or already be settled. A test's own later answer to a key already answered is
// skipped. Accepted writes' re-asks are answered by the tests themselves (`reloads`). Once a write has been accepted,
// what the server last said may be out of date, so a re-ask asked after it (an app may put off re-asking while another
// of its writes is out) is left for the test's own answer until the test answers that key again (2026-12-21).
const FETCH = /^(fetchCards|fetchChecklist|fetchArchived):/;
/** the whole board as text, to compare two moments */
export async function snap(app) {
  const col = async n => JSON.stringify(await app.page.locator(`[data-testid="col-${n}"] [data-testid="card"]`).allTextContents().then(r => r.map(t => t.replace(/\s+/g, " ").trim())));
  await app.page.waitForTimeout(60);
  const t = async id => (await app.exists(id)) ? await app.text(id) : null;
  return `todo ${await col("todo")} doing ${await col("doing")} done ${await col("done")} | ${await t("head-todo")} ${await t("head-doing")} ${await t("head-done")} | ${await t("progress")} | items ${JSON.stringify(await app.items("item"))}`;
}
function server(app) {
  const last = new Map([["fetchCards:todo", TODO], ["fetchCards:doing", DOING], ["fetchCards:done", DONE]]);
  const answered = new Set();
  const outdated = new Set();   // keys whose last answer predates an accepted write
  const land = app.land.bind(app), fail = app.fail.bind(app);
  const s = Object.create(app);
  s.land = async (key, value) => {
    if (!FETCH.test(key)) for (const k of last.keys()) outdated.add(k);
    if (FETCH.test(key)) {
      last.set(key, value); outdated.delete(key);
      const skip = answered.has(key) && !(await app.pending()).includes(key);
      answered.delete(key);
      if (skip) return;
    }
    return land(key, value);
  };
  s.landIfAsked = async (key, value) => { if ((await app.pending()).includes(key)) return s.land(key, value); if (FETCH.test(key)) { last.set(key, value); outdated.delete(key); answered.delete(key); } };
  s.landOnly = async (fn, value) => s.land(await app.only(fn), value);
  s.lastAnswer = key => last.get(key);   // what the server last said for a fetch (to answer a re-ask a test leaves unnamed)
  s.fail = async (key, message) => {
    const before = new Set((await app.pending()).filter(k => FETCH.test(k)));
    const held = await snap(app);
    await fail(key, message);
    const reasks = (await app.pending()).filter(k => FETCH.test(k) && !before.has(k) && last.has(k) && !outdated.has(k));
    if (!reasks.length) return;
    const waiting = await snap(app);
    for (let i = 0; i < 3; i++) for (const k of reasks) if ((await app.pending()).includes(k)) { await land(k, last.get(k)); answered.add(k); }
    const settled = await snap(app);
    if (waiting !== held && waiting !== settled) throw new Error(`while the re-asks of the declined ${key} were out, the screen was neither as before nor settled.\n    before:  ${held}\n    waiting: ${waiting}\n    settled: ${settled}`);
  };
  s.failOnly = async (fn, message) => s.fail(await app.only(fn), message);
  return s;
}
/** the tests, run against a server that answers a decline's re-asks */
export const withServer = tests => tests.map(t => ({ ...t, run: app => t.run(server(app)) }));
/** the expected screen, or the screen as it was before (a hold: another write still out, nothing torn); else a tear */
export async function expectedOrHeld(app, held, check, what) {
  try { await check(); }
  catch (e) { const now = await snap(app); if (now !== held) throw new Error(`${what}: neither expected (${e.message}) nor as before.\n    before: ${held}\n    now:    ${now}`); }
}
/** answer the column re-asks still out, a few rounds (an app may ask again once an answer lands) */
export async function reloads(app, todo, doing = DOING, done = DONE) {
  for (let i = 0; i < 3; i++) {
    if (todo) await app.landIfAsked("fetchCards:todo", todo);
    if (doing) await app.landIfAsked("fetchCards:doing", doing);
    if (done) await app.landIfAsked("fetchCards:done", done);
  }
}
