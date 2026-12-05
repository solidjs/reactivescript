// Board v2 prototype (2026-12-04, Ryan): the server enforces the Doing limit too. Exploratory, not part of round 15.
// The server takes writes in its own order, so a move into Doing the screen allowed (a move out was showing) can be
// refused when the server gets it first.
import { DOING, DOING3, DONE, TODO, card, loaded, move } from "./fixtures.mjs";

const [W, F] = [card(TODO[0]), card(TODO[1])];
const [R, D] = [card(DOING[0]), card(DOING[1])];
const X = card(DOING3[2]), K = card(DONE[0]);
/** answer the column re-asks still out, a few rounds; a column not given answers as the server now holds it */
async function reloads(app, cols) {
  for (let i = 0; i < 3; i++) for (const [k, v] of Object.entries(cols)) await app.landIfAsked(`fetchCards:${k}`, v);
}

export default [
  { name: "limit: a move into Doing the server refuses as full goes back, with the server's reason", async run(app) {
    await loaded(app, TODO, DOING3);
    await move(app, 6, "right");                       // #6 out of Doing (Doing shows 2)
    await move(app, 2, "right");                       // #2 in (Doing shows 3 again)
    await app.fail("moveCard:2,doing,2", "Doing is full");   // the server got #2 first: its Doing still holds 3
    await reloads(app, { todo: TODO, doing: DOING3 });
    // the decline may hold with the move out (they share Doing's list: a ruled hold) or show now
    await app.land("moveCard:6,done,1", { id: 6, column: "done", index: 1 });
    await reloads(app, { todo: TODO, doing: DOING, done: [...DONE, DOING3[2]] });
    await app.colRows("todo", [W, F]); await app.colRows("doing", [R, D]); await app.colRows("done", [K, X]);
    await app.eq("head-doing", "Doing (2)");
    await app.see("move-error", "move error: Doing is full");
  } },
  { name: "limit: the move out lands first, then the move in is accepted", async run(app) {
    await loaded(app, TODO, DOING3);
    await move(app, 6, "right");
    await move(app, 2, "right");
    await app.land("moveCard:6,done,1", { id: 6, column: "done", index: 1 });
    await app.land("moveCard:2,doing,2", { id: 2, column: "doing", index: 2 });
    await reloads(app, { todo: [TODO[0]], doing: [...DOING, TODO[1]], done: [...DONE, DOING3[2]] });
    await app.colRows("todo", [W]); await app.colRows("doing", [R, D, F]); await app.colRows("done", [K, X]);
  } },
  { name: "limit: another user filled Doing; our move in is refused as full, and the board shows why", async run(app) {
    await loaded(app);                                 // Doing shows #3, #4
    // meanwhile another user moved #1 into Doing; the app isn't told (the server's Doing: #3, #4, #1)
    await move(app, 2, "right");                       // allowed on screen: Doing shows 2
    await app.fail("moveCard:2,doing,2", "Doing is full");
    await reloads(app, { todo: [TODO[1]], doing: [...DOING, TODO[0]], done: DONE });
    await app.see("move-error", "move error: Doing is full");
    // the refusal names a full Doing: the screen may not show Doing with room beside it
    await app.colRows("doing", [R, D, W]);
    await app.eq("head-doing", "Doing (3)");
  } },
];
