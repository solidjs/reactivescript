// desk9 hold probes for the two overlap tests the Effect UI reference fails (not a grader): Effect UI runs no stored
// fetch under a live patch, so a load asked while the write is out waits for it. Each probe checks the screen keeps
// what it showed (a hold, not a tear) and is right once the write and the re-asks land.
import { D3, OPEN, selected, rename } from "../../tasks/rename/fixtures.mjs";
import { loaded, rowClose, rowsWithout } from "../../tasks/rows/fixtures.mjs";
const snap = async (app, id) => JSON.stringify([await app.items("issue"), await app.items(id), await app.pending()]);
export default [
  { name: "HOLD a detail retried while a rename is out", async run(app) {
    await selected(app);
    await rename(app, "Crash at boot");
    await app.click("retry");
    const held = await snap(app, "detail");
    console.error(`  held: ${held}`);
    await app.land("renameIssue:3,Crash at boot", { id: 3, title: "Crash at boot" });
    await app.landIfAsked("fetchIssues:open", OPEN.map(i => i.id === 3 ? { ...i, title: "Crash at boot" } : i));
    await app.land("fetchIssue:3", { ...D3, title: "Crash at boot" });
    await app.see("detail", "#3 Crash at boot");
    console.error(`  settled: ${await snap(app, "detail")}`);
  } },
  { name: "HOLD open issues re-opened while a row close is out", async run(app) {
    await loaded(app);
    await rowClose(app, 1);
    await app.click("filter-closed");
    await app.landOnly("fetchIssues", []);
    await app.click("filter-open");
    console.error(`  held: ${await snap(app, "list")}`);
    await app.rows("issue", rowsWithout(3));
    await app.land("closeIssue:3", { id: 3 });
    await app.landIfAsked("fetchIssues:open", OPEN.filter(i => i.id !== 3));
    await app.landIfAsked("fetchIssues:closed", []);
    await app.rows("issue", rowsWithout(3));
    await app.eq("tab-issues", "Issues (2)");
    console.error(`  settled: ${await snap(app, "list")}`);
  } }
];
