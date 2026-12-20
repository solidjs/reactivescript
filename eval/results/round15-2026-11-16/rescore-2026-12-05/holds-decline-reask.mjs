// Hold probe (2026-12-05, Ryan's ruling: every write re-asks after the try, on accept and on decline). A declined write
// may keep its guess until the answers it re-asks land; that wait is a valid hold in every arm. This probe replays every
// board test that declines a write (visible, hidden, overlap). Right after each decline it answers the re-asks the
// decline started with what the server last said for that key (a decline leaves the server as it was). Between the
// decline and those answers the screen must be either as before the decline or already settled (nothing torn); then the
// test goes on unchanged and must pass. The earlier hold probes that decline a write are replayed the same way. A test's own later answer to a key the probe already answered is skipped.
import visible from "../../../tasks/board/visible.mjs";
import hidden from "../../../tasks/board/hidden.mjs";
import overlap from "../../../tasks/board/hidden-overlap.mjs";
import holds from "../trace/holds.mjs";
import probe3 from "../../board-probe-2026-11-17/trace/holds-probe3.mjs";
import noc from "../../board-probe-2026-11-17/trace/holds-noc.mjs";
import renameDecline from "../../rerun-2026-11-23/trace/holds-rename-decline.mjs";
import { DOING, DONE, TODO, TODO_ROWS, card, loaded, move } from "../../../tasks/board/fixtures.mjs";

const FETCH = /^(fetchCards|fetchChecklist|fetchArchived):/;
async function snap(app) {
  const col = async n => JSON.stringify(await app.page.locator(`[data-testid="col-${n}"] [data-testid="card"]`).allTextContents().then(r => r.map(t => t.replace(/\s+/g, " ").trim())));
  await app.page.waitForTimeout(60);
  const t = async id => (await app.exists(id)) ? await app.text(id) : null;
  return `todo ${await col("todo")} doing ${await col("doing")} done ${await col("done")} | ${await t("head-todo")} ${await t("head-doing")} ${await t("head-done")} | items ${JSON.stringify(await app.items("item"))} | ${await t("error")}`;
}

function wrap(app) {
  const last = new Map([["fetchCards:todo", TODO], ["fetchCards:doing", DOING], ["fetchCards:done", DONE]]);
  const answered = new Set();   // keys the probe answered and the test has not yet answered itself
  const land = app.land.bind(app), fail = app.fail.bind(app);
  const w = Object.create(app);
  w.land = async (key, value) => {
    if (FETCH.test(key)) {
      last.set(key, value);
      if (answered.has(key) && !(await app.pending()).includes(key)) { answered.delete(key); console.error(`  (skip ${key}: probe answered it)`); return; }
      answered.delete(key);
    }
    return land(key, value);
  };
  w.landIfAsked = async (key, value) => { if ((await app.pending()).includes(key)) return w.land(key, value); if (FETCH.test(key)) { last.set(key, value); answered.delete(key); } };
  w.landOnly = async (fn, value) => w.land(await app.only(fn), value);
  w.fail = async (key, message) => {
    const before = new Set((await app.pending()).filter(k => FETCH.test(k)));
    const held = await snap(app);
    await fail(key, message);
    const reasks = (await app.pending()).filter(k => FETCH.test(k) && !before.has(k) && last.has(k));
    if (!reasks.length) return;
    const waiting = await snap(app);
    for (let i = 0; i < 3; i++) for (const k of reasks) if ((await app.pending()).includes(k)) { await land(k, last.get(k)); answered.add(k); }
    const settled = await snap(app);
    if (waiting !== held && waiting !== settled) throw new Error(`decline ${key}: TEAR while its re-asks were out.\n    before:  ${held}\n    waiting: ${waiting}\n    settled: ${settled}`);
    console.error(`  decline ${key}: re-asked ${reasks.join(", ")}; ${waiting === settled ? "settled at once" : "HELD until re-ask"}`);
  };
  w.failOnly = async (fn, message) => w.fail(await app.only(fn), message);
  return w;
}

const declines = t => /\.fail(Only)?\(/.test(t.run.toString());
// a decline beside another move still out, both re-asking the same columns: the decline (card back, its error) may wait
// for the other move too; once that lands and its re-asks are answered, the error shows and the board is the server's
const extra = [
  { name: "HOLD a move error stays when another move is accepted", async run(app) {
    await loaded(app);
    await move(app, 1, "down");
    await move(app, 3, "down");
    await app.fail("moveCard:1,todo,1", "nope");
    await app.land("moveCard:3,doing,1", { id: 3, column: "doing", index: 1 });
    for (let i = 0; i < 3; i++) for (const [k, v] of [["todo", TODO], ["doing", [DOING[1], DOING[0]]], ["done", DONE]]) await app.landIfAsked(`fetchCards:${k}`, v);
    await app.see("move-error", "move error: nope");
    await app.colRows("todo", TODO_ROWS); await app.colRows("doing", [card(DOING[1]), card(DOING[0])]);
  } },
];
// the tests, then the earlier hold probes (a decline beside another write still out may hold for that write too)
const strip = n => n.replace(/^HOLD /, "");
export default [...visible, ...hidden, ...overlap, ...holds, ...probe3, ...noc, ...renameDecline, ...extra].filter(declines)
  .map(t => ({ name: `HOLD ${strip(t.name)}`, run: app => t.run(wrap(app)) }));
