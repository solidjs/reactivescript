// The server's answers to a decline's re-asks, for desk9 (2026-12-21, as board v2's fixtures since 2026-12-05). The
// guide's write shape re-asks what it guessed on after the `try`, declined or accepted, and its guesses stay until those
// answers land. The desk9 tests came from round 15, when the guide re-asked inside the `try`, so they never answered a
// decline's re-ask and such an app held the declined guess until the test timed out. Now, after a decline, the tests
// answer each re-ask that decline started with what the server last said for it (a decline changes nothing there).
// Between the decline and those answers the screen must stay as it was before the decline or already be settled. Once
// a write has been accepted what the server last said may be out of date, so those keys are left for the test's own
// answer. A test's own later answer to a key already answered this way is skipped. Apps that don't re-ask see no change.
const FETCH = /^(fetchIssues|fetchIssue|fetchComments|fetchLabels|loadSettings):/;
const IDS = ["list", "detail", "row-error", "count", "comments", "labels", "saved", "settings"];
export async function snap(app) {
  await app.page.waitForTimeout(60);
  const out = [];
  for (const id of IDS) out.push(`${id}: ${(await app.exists(id)) ? await app.text(id) : "-"}`);
  return out.join(" | ");
}
function server(app) {
  const last = new Map(), answered = new Set(), outdated = new Set();
  const land = app.land.bind(app), fail = app.fail.bind(app);
  const s = app;   // in place: the chained suites (desk/pages.mjs) remap the app's own methods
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
  s.fail = async (key, message) => {
    if (FETCH.test(key)) { answered.delete(key); return fail(key, message); }   // a failed read is not a decline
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
export const withServer = tests => tests.map(t => ({ ...t, run: app => t.run(server(app)) }));
