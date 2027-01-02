// Hidden tests: the order answers arrive in, changes that overlap, and a mailbox that changes meanwhile.
// Never shown to the agent. What the brief leaves open is accepted either way (NOTES.md).
import { folder, opened, openThread, rowText, search, withServer } from "./fixtures.mjs";

const mail = (id, from, subject, at, more) => box => box.threads.push({ id, from, subject, at, unread: true, folder: "inbox", messages: [{ id: id * 10 + 1, from, text: "Hi" }], ...more });
const names = rows => rows.map(r => r.replace(/^● /, "").split(" · ")[0]);
/** after a switch: `loading` at once with no old rows, or the old rows whole with `loading` beside them */
async function switched(s, id, rowsId, was, right, what) {
  const t = await s.text(id) ?? "", rows = await s.items(rowsId);
  if (JSON.stringify(rows) === JSON.stringify(right)) return;   // the app already had it
  if (!/loading/.test(t)) throw new Error(`${what}: [${id}] shows "${t}" and nothing says it is loading`);
  if (rows.length && JSON.stringify(rows) !== JSON.stringify(was)) throw new Error(`${what}: [${id}] shows neither loading nor the previous content whole: ${JSON.stringify(rows)}`);
}

export default withServer([
  // switching and searching
  { name: "the archive opened and left again before it answered: the inbox stays", async run(s) {
    await opened(s);
    await s.click("folder-archive");
    await s.click("folder-inbox");
    await s.landIfAsked("fetchThreads:inbox", s.box.answer("fetchThreads:inbox"));
    await s.shows([8, 7, 6, 5]);
    await s.landIfAsked("fetchThreads:archive", s.box.answer("fetchThreads:archive"));
    await s.reads();
    await s.shows([8, 7, 6, 5]);
  } },
  { name: "opening a folder for the first time says it is loading", async run(s) {
    await opened(s);
    const was = await s.items("row");
    await s.click("folder-archive");
    await switched(s, "threads", "row", was, ["● Eli · Budget for April", "Fay · Team photo"], "after opening the archive");
    await s.reads();
    await s.shows([4, 3]);
  } },
  { name: "two searches answered in reverse order: the later one's results stay", async run(s) {
    await opened(s);
    await s.type("search", "budget");
    await s.type("search", "team");
    await s.landIfAsked("searchThreads:team", s.box.answer("searchThreads:team"));
    await s.landIfAsked("searchThreads:budget", s.box.answer("searchThreads:budget"));
    await s.reads();
    await s.shows([3], { found: true });
    await s.see("results-for", `results for "team"`);
  } },
  { name: "while newer results are on their way, the old rows stay under the query they answer", async run(s) {
    await opened(s);
    await search(s, "budget");
    await s.type("search", "team");
    await s.shows([8, 4], { found: true });
    await s.see("results-for", `results for "budget"`);
    await s.seePage("searching…");
    await s.reads();
    await s.shows([3], { found: true });
    await s.see("results-for", `results for "team"`);
  } },
  { name: "a failed search, then a new one: the new results show and the error is gone", async run(s) {
    await opened(s);
    await s.type("search", "budget");
    await s.fail("searchThreads:budget", "offline");
    await search(s, "team");
    await s.shows([3], { found: true });
    await s.notSee("threads", "error: offline");
  } },
  { name: "a search emptied before it answered: the folder's list stays", async run(s) {
    await opened(s);
    await s.type("search", "budget");
    await s.type("search", "");
    await s.reads();
    await s.landIfAsked("searchThreads:budget", s.box.answer("searchThreads:budget"));
    await s.shows([8, 7, 6, 5]);
  } },
  { name: "opening a folder empties the search", async run(s) {
    await opened(s);
    await search(s, "budget");
    await folder(s, "archive");
    await s.hasValue("search", "");
    await s.shows([4, 3]);
  } },

  // one thread, every place
  { name: "a result that is archived stays, its row follows, and so do the counts and the open thread", async run(s) {
    await opened(s);
    await openThread(s, "Ben");
    await search(s, "lunch");
    await s.check("Ben");
    await s.click("archive");
    await s.shows([7], { found: true, over: { 7: { folder: "archive" } } });
    await s.see("thread", "in archive");
    await s.accept("moveThreads:[7],archive");
    await s.reads();
    await s.shows([7], { found: true });
    await s.see("thread", "in archive");
    await search(s, "");
    await s.shows([8, 6, 5]);
  } },
  { name: "a thread archived but not answered yet shows in the archive, in its place", async run(s) {
    await opened(s);
    await s.check("● Cara");
    await s.click("archive");
    await folder(s, "archive");
    await s.shows([6, 4, 3], { over: { 6: { folder: "archive" } } });
    await s.counts(1, 2);
    await s.decline("moveThreads:[6],archive", "no access");
    await s.reads();
    await s.shows([4, 3]);
    await s.counts(2, 1);
    await folder(s, "inbox");
    await s.shows([8, 7, 6, 5]);
  } },
  { name: "a search made while a change is waiting shows the change", async run(s) {
    await opened(s);
    await s.check("● Ann");
    await s.click("mark-read");
    await search(s, "budget");
    await s.shows([8, 4], { found: true, over: { 8: { unread: false } } });
    await s.accept("setUnread:[8],false");
    await s.reads();
    await s.shows([8, 4], { found: true });
    await s.counts(1, 1);
  } },
  { name: "opening a thread marks it read in the results and the count; declined, both go back", async run(s) {
    await opened(s);
    await search(s, "budget");
    await openThread(s, "● Ann");
    await s.shows([8, 4], { found: true, over: { 8: { unread: false } } });
    await s.counts(1, 1);
    await s.decline("setUnread:[8],false", "no access");
    await s.reads();
    await s.shows([8, 4], { found: true });
    await s.counts(2, 1);
    await s.see("change-error", "change error: no access");
    await s.see("thread", "Budget for May");
  } },

  // selection
  { name: "checks go away when the search changes and when a folder opens", async run(s) {
    await opened(s);
    await s.check("● Ann", "Ben");
    await search(s, "b");
    await s.eq("selected", "0 selected");
    await s.check("● Ann");
    await s.eq("selected", "1 selected");
    await folder(s, "inbox");
    await s.eq("selected", "0 selected");
    await s.isChecked("● Ann", false);
  } },
  { name: "a checked row that leaves the list isn't counted or changed, and comes back unchecked", async run(s) {
    await opened(s);
    await s.check("● Ann", "Ben");
    await s.outside(box => { box.get(8).folder = "archive"; });
    await s.reads();
    await s.shows([7, 6, 5]);
    await s.eq("selected", "1 selected");
    await s.outside(box => { box.get(8).folder = "inbox"; });
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.isChecked("● Ann", false);
    await s.isChecked("Ben", true);
    await s.eq("selected", "1 selected");
    await s.click("mark-unread");
    await s.inAir("setUnread:[7],true");
  } },
  { name: "new mail while rows are checked keeps them checked", async run(s) {
    await opened(s);
    await s.check("● Cara");
    await s.outside(mail(9, "Gus", "Parking", 90));
    await s.reads();
    await s.shows([9, 8, 7, 6, 5]);
    await s.isChecked("● Cara", true);
    await s.isChecked("● Gus", false);
    await s.click("archive");
    await s.inAir("moveThreads:[6],archive");
  } },
  { name: "the buttons follow what the checked rows are now", async run(s) {
    await opened(s);
    await s.check("● Ann");
    await s.disabled("mark-read", false); await s.disabled("mark-unread", true);
    await s.outside(box => { box.get(8).unread = false; });
    await s.reads();
    await s.isChecked("Ann", true);
    await s.disabled("mark-read", true); await s.disabled("mark-unread", false);
  } },

  // changes that overlap
  { name: "two changes, both accepted, the second first", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("archive");
    await s.check("● Cara"); await s.click("mark-read");
    await s.accept("setUnread:[6],false");
    await s.rows("row", ["Ben · Lunch on Friday", "Cara · Launch plan", "Dev · Old invoices"]);
    await s.agrees("inbox");
    await s.accept("moveThreads:[8],archive");
    await s.reads();
    await s.shows([7, 6, 5]);
    await s.counts(0, 2);
    await s.upToDate();
  } },
  { name: "two changes, the first declined after the second was accepted", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("archive");
    await s.check("● Cara"); await s.click("archive");
    await s.accept("moveThreads:[6],archive");
    await s.decline("moveThreads:[8],archive", "no access");
    await s.reads();
    await s.shows([8, 7, 5]);
    await s.counts(1, 2);
    await s.see("change-error", "change error: no access");
  } },
  { name: "two changes, the second declined, the first still waiting", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("archive");
    await s.check("● Cara"); await s.click("archive");
    await s.decline("moveThreads:[6],archive", "no access");
    if (names(await s.items("row")).includes("Ann")) throw new Error("the thread of the change still waiting came back");
    await s.accept("moveThreads:[8],archive");
    await s.reads();
    await s.shows([7, 6, 5]);
    await s.counts(1, 2);
  } },
  { name: "marked read then unread, answered in reverse order: it ends unread", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("mark-read");
    await s.check("Ann"); await s.click("mark-unread");
    await s.shows([8, 7, 6, 5]);
    await s.accept("setUnread:[8],true");
    await s.shows([8, 7, 6, 5]);
    await s.accept("setUnread:[8],false");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.counts(2, 1);
  } },
  { name: "a marked thread is archived too: both changes show everywhere", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("mark-read");
    await s.check("Ann"); await s.click("archive");
    await s.shows([7, 6, 5]);
    await s.counts(1, 1);
    await s.decline("setUnread:[8],false", "no access");
    await s.accept("moveThreads:[8],archive");
    await s.reads();
    await s.shows([7, 6, 5]);
    await s.counts(1, 2);
    await folder(s, "archive");
    await s.shows([8, 4, 3]);
  } },
  { name: "a later change accepted: the earlier change's error is gone", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("archive");
    await s.decline("moveThreads:[8],archive", "no access");
    await s.reads();
    await s.see("change-error", "change error: no access");
    await s.check("Ben"); await s.click("archive");
    await s.accept("moveThreads:[7],archive");
    await s.reads();
    await s.notSee("change-error", "no access");
  } },
  { name: "a later change declined: its error shows instead", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("archive");
    await s.decline("moveThreads:[8],archive", "no access");
    await s.reads();
    await s.check("Ben"); await s.click("archive");
    await s.decline("moveThreads:[7],archive", "too late");
    await s.reads();
    await s.see("change-error", "change error: too late");
    await s.notSee("change-error", "no access");
  } },

  { name: "an accepted change doesn't go back while the app asks again, nor when that fails", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("archive");
    await s.accept("moveThreads:[8],archive", { again: false });
    await s.shows([7, 6, 5]);
    for (const k of await s.pending()) await s.fail(k, "offline");
    await s.shows([7, 6, 5]);
    await s.agrees("inbox");
  } },

  // undo
  { name: "undo before the change is answered", async run(s) {
    await opened(s);
    await s.check("● Ann", "Ben"); await s.click("archive");
    await s.click("undo");
    await s.shows([8, 7, 6, 5]);
    await s.counts(2, 1);
    await s.accept("moveThreads:[8,7],archive");
    await s.agrees("inbox");
    await s.accept("moveThreads:[8,7],inbox");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.counts(2, 1);
    await s.upToDate();
  } },
  { name: "undo answered before the change it undoes", async run(s) {
    await opened(s);
    await s.check("● Ann", "Ben"); await s.click("archive");
    await s.click("undo");
    await s.accept("moveThreads:[8,7],inbox");
    await s.shows([8, 7, 6, 5]);
    await s.accept("moveThreads:[8,7],archive");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.counts(2, 1);
  } },
  { name: "undo declined: the change stays, with the error", async run(s) {
    await opened(s);
    await s.check("● Ann", "Ben"); await s.click("archive");
    await s.accept("moveThreads:[8,7],archive");
    await s.reads();
    await s.click("undo");
    await s.decline("moveThreads:[8,7],inbox", "no access");
    await s.reads();
    await s.shows([6, 5]);
    await s.counts(1, 2);
    await s.see("change-error", "change error: no access");
  } },
  { name: "undo of mark-read puts back only the rows it changed", async run(s) {
    await opened(s);
    await s.check("● Ann", "Ben", "● Cara"); await s.click("mark-read");
    await s.click("undo");
    await s.inAir("setUnread:[8,6],true");
    await s.shows([8, 7, 6, 5]);
    await s.accept("setUnread:[8,6],false");
    await s.accept("setUnread:[8,6],true");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.counts(2, 1);
  } },
  { name: "undo works after the folder was changed", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("archive");
    await folder(s, "archive");
    await s.see("last-change", "1 archived");
    await s.click("undo");
    await s.shows([4, 3]);
    await s.accept("moveThreads:[8],archive");
    await s.accept("moveThreads:[8],inbox");
    await s.reads();
    await s.shows([4, 3]);
    await folder(s, "inbox");
    await s.shows([8, 7, 6, 5]);
  } },
  { name: "the latest change is the one last-change describes, also when an earlier one is declined", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("archive");
    await s.check("Ben", "Dev"); await s.click("mark-unread");
    await s.see("last-change", "2 marked unread");
    await s.decline("moveThreads:[8],archive", "no access");
    await s.see("last-change", "2 marked unread");
    await s.accept("setUnread:[7,5],true");
    await s.reads();
    await s.see("last-change", "2 marked unread");
    await s.shows([8, 7, 6, 5]);
    await s.click("undo");
    await s.inAir("setUnread:[7,5],false");
  } },

  // the mailbox changes meanwhile
  { name: "new mail while an archive is waiting doesn't bring the archived row back", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("archive");
    await s.outside(mail(9, "Gus", "Parking", 90));
    await s.reads();
    const rows = names(await s.items("row"));
    if (rows.includes("Ann")) throw new Error(`the archived row came back: ${JSON.stringify(rows)}`);
    await s.agrees("inbox");
    await s.accept("moveThreads:[8],archive");
    await s.reads();
    await s.shows([9, 7, 6, 5]);
    await s.counts(2, 2);
    await s.upToDate();
  } },
  { name: "new mail while a mark is waiting doesn't undo the mark", async run(s) {
    await opened(s);
    await s.check("● Ann"); await s.click("mark-read");
    await s.outside(mail(9, "Gus", "Parking", 90));
    await s.reads();
    const rows = await s.items("row");
    if (!rows.includes("Ann · Budget for May")) throw new Error(`the mark was undone: ${JSON.stringify(rows)}`);
    await s.agrees("inbox");
    await s.decline("setUnread:[8],false", "no access");
    await s.reads();
    await s.shows([9, 8, 7, 6, 5]);
    await s.counts(3, 1);
  } },
  { name: "the counts answered before the list, and the list before the counts: they agree, or the page says updating", async run(s) {
    await opened(s);
    for (const [id, first, then] of [[9, "fetchCounts:", "fetchThreads:inbox"], [10, "fetchThreads:inbox", "fetchCounts:"]]) {
      await s.outside(mail(id, `Gus${id}`, "Parking", id * 10));
      await s.landIfAsked(first, s.box.answer(first));
      await s.agrees("inbox");
      await s.landIfAsked(then, s.box.answer(then));
      await s.agrees("inbox");
      await s.reads();
    }
    await s.shows([10, 9, 8, 7, 6, 5]);
    await s.counts(4, 1);
    await s.upToDate();
  } },
  { name: "two notices in a row, the first one's answers first: the app ends on the newest mailbox", async run(s) {
    await opened(s);
    const keys = ["fetchThreads:inbox", "fetchCounts:"];
    await s.outside(mail(9, "Gus", "Parking", 90));
    const old = Object.fromEntries(keys.map(k => [k, s.box.answer(k)]));
    await s.outside(mail(10, "Hal", "Keys", 100));
    // an app may have asked once or twice; the first call was answered from before the second notice
    for (const k of keys) {
      const n = await s.inAirCount(k);
      if (n) await s.landOne(k, 0, old[k]);
    }
    await s.reads();
    await s.shows([10, 9, 8, 7, 6, 5]);
    await s.counts(4, 1);
    await s.upToDate();
  } },
  { name: "two notices in a row, the first one's answers last: the app ends on the newest mailbox", async run(s) {
    await opened(s);
    const keys = ["fetchThreads:inbox", "fetchCounts:"];
    await s.outside(mail(9, "Gus", "Parking", 90));
    const old = Object.fromEntries(keys.map(k => [k, s.box.answer(k)]));
    await s.outside(mail(10, "Hal", "Keys", 100));
    // an app may have asked once or twice; the first call was answered from before the second notice
    for (const k of keys) {
      const n = await s.inAirCount(k);
      if (n > 1) await s.landOne(k, -1, s.box.answer(k));
      if (n) await s.landOne(k, 0, old[k]);
    }
    await s.reads();
    await s.shows([10, 9, 8, 7, 6, 5]);
    await s.counts(4, 1);
    await s.upToDate();
  } },
  { name: "the open thread gets new mail as its last message, and stays unread", async run(s) {
    await opened(s);
    await openThread(s, "Ben");
    await s.outside(box => { const t = box.get(7); t.messages.push({ id: 73, from: "Ben", text: "Table for two" }); t.at = 95; t.unread = true; });
    await s.rows("message", ["Ben: Noon?", "Me: Sure"]);
    await s.reads();
    await s.rows("message", ["Ben: Noon?", "Me: Sure", "Ben: Table for two"]);
    await s.shows([7, 8, 6, 5]);
    await s.counts(3, 1);
    await s.noneInAir("setUnread");
  } },
  { name: "the open thread is archived by someone else: it stays open and says so", async run(s) {
    await opened(s);
    await openThread(s, "Ben");
    await s.outside(box => { box.get(7).folder = "archive"; });
    await s.reads();
    await s.shows([8, 6, 5]);
    await s.see("thread", "Lunch on Friday", "in archive");
    if (await s.exists("archive-open")) throw new Error("archive-open shows for a thread in the archive");
  } },
  { name: "someone else's change shows in the results too", async run(s) {
    await opened(s);
    await search(s, "budget");
    await s.outside(box => { box.get(8).unread = false; box.get(4).folder = "inbox"; });
    await s.notSee("threads", "loading");
    await s.reads();
    await s.shows([8, 4], { found: true });
    await s.counts(2, 0);
    await search(s, "");
    await s.shows([8, 7, 6, 5, 4]);
  } },
  { name: "a folder opened again after the mailbox changed elsewhere is up to date", async run(s) {
    await opened(s);
    await folder(s, "archive");
    await s.outside(mail(9, "Gus", "Parking", 90));
    await s.reads();
    await folder(s, "inbox");
    await s.shows([9, 8, 7, 6, 5]);
    await s.counts(3, 1);
  } },
  { name: "a failed update, then a notice that succeeds: the message is gone", async run(s) {
    await opened(s);
    await s.outside(mail(9, "Gus", "Parking", 90));
    for (const k of (await s.pending())) await s.fail(k, "offline");
    await s.shows([8, 7, 6, 5]);
    await s.see("status", "can't update: offline");
    await s.outside(() => {});
    await s.reads();
    await s.shows([9, 8, 7, 6, 5]);
    await s.upToDate();
  } },
  { name: "counts that fail on open leave the list working; retry-update asks again", async run(s) {
    await s.fail("fetchCounts:", "offline");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.see("status", "can't update: offline");
    await s.click("retry-update");
    await s.reads();
    await s.counts(2, 1);
    await s.upToDate();
  } },

  // the open thread
  { name: "two threads opened in turn, answered in reverse order: the second stays", async run(s) {
    await opened(s);
    await s.clickText("row", "Ben");
    await s.clickText("row", "Dev");
    await s.landIfAsked("fetchThread:5", s.box.answer("fetchThread:5"));
    await s.landIfAsked("fetchThread:7", s.box.answer("fetchThread:7"));
    await s.reads();
    await s.see("thread", "Old invoices");
    await s.rows("message", ["Dev: Filed"]);
  } },
  { name: "opening another thread says it is loading, and never mixes the two", async run(s) {
    await opened(s);
    await openThread(s, "Ben");
    await s.clickText("row", "Dev");
    await switched(s, "thread", "message", ["Ben: Noon?", "Me: Sure"], ["Dev: Filed"], "after opening another thread");
    const t = await s.text("thread");
    if (t.includes("Old invoices") && t.includes("Noon?")) throw new Error(`[thread] mixes two threads: "${t}"`);
    await s.reads();
    await s.see("thread", "Old invoices");
    await s.rows("message", ["Dev: Filed"]);
  } },
  { name: "an open thread stays open when a folder opens and when the search changes", async run(s) {
    await opened(s);
    await openThread(s, "Ben");
    await folder(s, "archive");
    await s.see("thread", "Lunch on Friday");
    await search(s, "team");
    await s.see("thread", "Lunch on Friday", "in inbox");
    await s.rows("message", ["Ben: Noon?", "Me: Sure"]);
  } },
  { name: "keep-unread while opening it is still being marked read: it ends unread", async run(s) {
    await opened(s);
    await openThread(s, "● Ann");
    await s.click("keep-unread");
    await s.shows([8, 7, 6, 5]);
    await s.counts(2, 1);
    await s.accept("setUnread:[8],false");
    await s.accept("setUnread:[8],true");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.counts(2, 1);
    await s.see("thread", "select a thread");
  } },
  { name: "archive-open declined: the thread goes back and stays closed", async run(s) {
    await opened(s);
    await openThread(s, "Ben");
    await s.click("archive-open");
    await s.decline("moveThreads:[7],archive", "no access");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.see("thread", "select a thread");
    await s.see("change-error", "change error: no access");
    await s.notSee("last-change", "archived");
  } },
  { name: "archive-open can be undone", async run(s) {
    await opened(s);
    await openThread(s, "Ben");
    await s.click("archive-open");
    await s.see("last-change", "1 archived");
    await s.click("undo");
    await s.shows([8, 7, 6, 5]);
    await s.accept("moveThreads:[7],archive");
    await s.accept("moveThreads:[7],inbox");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
  } },
]);
