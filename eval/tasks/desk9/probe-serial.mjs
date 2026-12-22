// Serial probe (2026-12-22, Ryan: a serial write queue is consistent, so its consequences are not defects).
// A test passes ("✓ SERIAL ...") only when the app holds the second write until the first one's answer, then sends it.
// One queue for every write, or one per kind of write, both count.
import { selected, loaded, rename } from "../rename/fixtures.mjs";
const writes = async app => (await app.pending()).filter(k => !/^(fetch|search|load)/.test(k));
async function serial(app, first, answer, second) {
  const p = await writes(app);
  if (p.length !== 1 || p[0] !== first) throw new Error(`not serial: writes in the air ${JSON.stringify(p)}`);
  await app.land(first, answer);
  for (let i = 0; i < 20 && !(await writes(app)).length; i++) await new Promise(r => setTimeout(r, 50));
  const q = await writes(app);
  if (!q.includes(second)) throw new Error(`second write never sent: ${JSON.stringify(q)}`);
}
export default [
  { name: "SERIAL assign, rename", async run(app) {
    await selected(app); await app.type("user", "ann"); await app.click("assign"); await rename(app, "Crash at boot");
    await serial(app, "assign:3,ann", { id: 3, assignee: "ann" }, "renameIssue:3,Crash at boot");
  } },
  { name: "SERIAL rename, rename", async run(app) {
    await selected(app); await rename(app, "Crash at boot"); await rename(app, "Crash on load");
    await serial(app, "renameIssue:3,Crash at boot", { id: 3, title: "Crash at boot" }, "renameIssue:3,Crash on load");
  } },
  { name: "SERIAL assign, assign", async run(app) {
    await selected(app); await app.type("user", "ann"); await app.click("assign"); await app.type("user", "bob"); await app.click("assign");
    await serial(app, "assign:3,ann", { id: 3, assignee: "ann" }, "assign:3,bob");
  } },
  { name: "SERIAL close, close", async run(app) {
    await selected(app); await app.click("close"); await app.click("row-close", 0);
    await serial(app, "closeIssue:3", { id: 3 }, "closeIssue:1");
  } },
];
