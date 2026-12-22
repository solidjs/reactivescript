// Serial probe (2026-12-22, Ryan: a serial write queue is consistent, so its consequences are not defects).
// A test passes ("✓ SERIAL ...") only when the app holds the second write until the first one's answer, then sends it.
// One queue for every write, or one per kind of write, both count.
import { addCard, loaded, move, toggle, withChecklist, withServer } from "./fixtures.mjs";
const writes = async app => (await app.pending()).filter(k => !k.startsWith("fetch"));
async function serial(app, first, answer, second) {
  const p = await writes(app);
  if (p.length !== 1 || !p[0].startsWith(first)) throw new Error(`not serial: writes in the air ${JSON.stringify(p)}`);
  await app.land(p[0], answer);
  for (let i = 0; i < 20 && !(await writes(app)).length; i++) await new Promise(r => setTimeout(r, 50));
  const q = await writes(app);
  if (!q.some(k => k.startsWith(second))) throw new Error(`second write never sent: ${JSON.stringify(q)}`);
}
export default withServer([
  { name: "SERIAL move, move", async run(app) {
    await loaded(app); await move(app, 3, "right"); await move(app, 4, "right");
    await serial(app, "moveCard:3,", { id: 3, column: "done", index: 1 }, "moveCard:4,");
  } },
  { name: "SERIAL add, add", async run(app) {
    await loaded(app); await addCard(app, "Plan sprint"); await addCard(app, "Retro");
    await serial(app, "addCard:todo,Plan sprint", { id: 7, title: "Plan sprint" }, "addCard:todo,Retro");
  } },
  { name: "SERIAL toggle, toggle", async run(app) {
    await withChecklist(app); await toggle(app, "patch"); await toggle(app, "test");
    await serial(app, "toggleItem:2,22,", { id: 22, done: true }, "toggleItem:2,23,");
  } },
  { name: "SERIAL one card moved twice", async run(app) {
    await loaded(app); await move(app, 2, "right"); await move(app, 2, "right");
    await serial(app, "moveCard:2,doing,", { id: 2, column: "doing", index: 2 }, "moveCard:2,done,");
  } },
]);
