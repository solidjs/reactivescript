// What the brief leaves open since 2026-12-24 (tasks/ux-principles.md). Never shown to the agent.
// - Selecting another card: the app may show the new card with "loading checklist" at once, or keep the previous card's
//   detail whole, with the word "loading" beside it, until the new one is ready. A hold with no sign fails, and so does a
//   mix of the two cards.
// - An old error may stay until the next write of its kind is answered. Once that write is accepted, it is gone.
import { L2 } from "./fixtures.mjs";

const LISTS = { 1: [{ id: 11, text: "outline", done: false }, { id: 12, text: "draft", done: false }], 2: L2, 3: [{ id: 31, text: "read", done: true }, { id: 32, text: "approve", done: true }] };

/** select card `id` while the detail shows `was` (["#2 Fix login", "in To do"]), and check the detail until the card's checklist answers; true when the previous detail was kept */
export async function selectAnother(app, id, was = ["#2 Fix login", "in To do"]) {
  const list = async () => `${JSON.stringify(await app.items("item"))} ${(await app.exists("progress")) ? await app.text("progress") : ""}`;
  const loadedBefore = !(await app.text("checklist") ?? "").includes("loading checklist"), before = await list();
  await app.clickText("card", `#${id} `);
  const t = await app.text("detail") ?? "";
  if (!t.includes(was[0])) return false;
  if (!was.every(p => t.includes(p)) || await list() !== before) throw new Error(`the detail still shows ${was[0]}, but not whole: "${t}"`);
  if (!/loading/.test(loadedBefore ? t.replace(/loading checklist/g, "") : t)) throw new Error(`the detail still shows ${was[0]} and nothing says that #${id} is loading: "${t}"`);
  return true;
}
/** answer card `id`'s checklist, if the app asked it */
export const landList = (app, id) => app.landIfAsked(`fetchChecklist:${id}`, LISTS[id]);
/** select card 1 while card 2's detail shows `error`: the error may stay with card 2's detail, never beside card 1 */
export async function selectingClears(app, error) {
  if (!(await selectAnother(app, 1))) await app.notSee("detail", error);
  await landList(app, 1);
  await app.see("detail", "#1 Write spec");
  await app.notSee("detail", error);
}
