// Round 7, chain step 4: every step's hidden tests so far, deduplicated by name. Never shown to the agent.
import s0 from "../labels/hidden.mjs";
import s1 from "../count/hidden.mjs";
import s2 from "../related/hidden.mjs";
import s3 from "../rows/hidden.mjs";
import { APP, D3, ANN, ITEM3, loaded, open, searched } from "./fixtures.mjs";

// after a retry, the brief asks for the loading text; the failure may stay beside it until the new answer (2026-12-24)
const retries = [
  { name: "retry: after a failed detail, retry says the issue is loading, then shows it without the failure", async run(app) {
    await loaded(app);
    await app.clickText("issue", "#3 ");
    await app.fail("fetchIssue:3", "timeout");
    await app.click("retry");
    await app.see("detail", "loading #3");
    await app.land("fetchIssue:3", D3);
    await app.see("detail", "stack trace attached");
    await app.notSee("detail", "timeout");
  } },
  { name: "retry: after a failed help item, retry-item says it is loading, then shows it without the failure", async run(app) {
    await open(app, "help");
    await searched(app, "app", APP);
    await app.clickText("hit", "applesauce");
    await app.fail("fetchItem:3", "timeout");
    await app.click("retry-item");
    await app.see("item", "loading…");
    await app.land("fetchItem:3", ITEM3);
    await app.see("item", "stewed apples");
    await app.notSee("item", "timeout");
  } },
  { name: "retry: after a failed load, retry-load says the settings are loading, then shows them without the failure", async run(app) {
    await open(app, "settings");
    await app.fail("loadSettings:", "network down");
    await app.click("retry-load");
    await app.see("load", "Loading settings…");
    await app.land("loadSettings:", ANN);
    await app.eq("saved", "Saved: Ann · light · compact");
    await app.notSee("load", "network down");
  } },
];

const seen = new Set();
export default [...s0, ...s1, ...s2, ...s3, ...retries].filter(t => !seen.has(t.name) && seen.add(t.name));
