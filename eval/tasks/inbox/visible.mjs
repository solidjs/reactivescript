// Visible tests: the agent sees and runs these.
import { folder, opened, openThread, search, withServer } from "./fixtures.mjs";

export default withServer([
  { name: "on open: the inbox loads, then shows its threads, newest first, and both counts", async run(s) {
    await s.eq("folder-inbox", "Inbox"); await s.eq("folder-archive", "Archive");
    await s.see("threads", "loading");
    await s.see("thread", "select a thread");
    await opened(s);
    await s.shows([8, 7, 6, 5]);
    await s.counts(2, 1);
    await s.upToDate();
  } },
  { name: "a folder that fails shows its error, and retry asks again", async run(s) {
    await s.fail("fetchThreads:inbox", "offline");
    await s.see("threads", "error: offline");
    await s.click("retry");
    await s.see("threads", "loading");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
  } },
  { name: "the archive shows its threads", async run(s) {
    await opened(s);
    await folder(s, "archive");
    await s.shows([4, 3]);
  } },

  // searching
  { name: "a search shows results from both folders and the query they answer", async run(s) {
    await opened(s);
    await s.type("search", "budget");
    await s.seePage("searching…");
    await s.reads();
    await s.shows([8, 4], { found: true });
    await s.see("results-for", `results for "budget"`);
    await s.notSeePage("searching…");
  } },
  { name: "a search with no matches says so, and emptying it shows the folder again", async run(s) {
    await opened(s);
    await search(s, "zebra");
    await s.see("threads", "nothing here");
    await search(s, "");
    await s.shows([8, 7, 6, 5]);
  } },
  { name: "a search that fails shows its error, and retry asks again", async run(s) {
    await opened(s);
    await s.type("search", "budget");
    await s.fail("searchThreads:budget", "offline");
    await s.see("threads", "error: offline");
    await s.click("retry");
    await s.reads();
    await s.shows([8, 4], { found: true });
  } },

  // changing many
  { name: "archiving the checked rows takes them off the list and out of the count at once, with one call", async run(s) {
    await opened(s);
    await s.eq("selected", "0 selected");
    await s.check("● Ann", "Ben");
    await s.eq("selected", "2 selected");
    await s.click("archive");
    await s.inAir("moveThreads:[8,7],archive");
    await s.shows([6, 5]);
    await s.counts(1, 2);
    await s.eq("selected", "0 selected");
    await s.see("last-change", "2 archived");
    await s.accept("moveThreads:[8,7],archive");
    await s.reads();
    await s.shows([6, 5]);
    await s.counts(1, 2);
    await s.upToDate();
  } },
  { name: "mark-read and mark-unread change only the rows that need it", async run(s) {
    await opened(s);
    await s.check("● Ann", "Ben", "● Cara");
    await s.click("mark-read");
    await s.inAir("setUnread:[8,6],false");
    await s.shows([8, 7, 6, 5], { over: { 8: { unread: false }, 6: { unread: false } } });
    await s.counts(0, 1);
    await s.see("last-change", "2 marked read");
    await s.accept("setUnread:[8,6],false");
    await s.reads();
    await s.check("Ann", "Ben");
    await s.click("mark-unread");
    await s.inAir("setUnread:[8,7],true");
    await s.counts(2, 1);
    await s.see("last-change", "2 marked unread");
  } },
  { name: "a button that would change nothing is disabled", async run(s) {
    await opened(s);
    for (const b of ["mark-read", "mark-unread", "archive", "to-inbox"]) await s.disabled(b);
    await s.check("Ben");
    await s.disabled("mark-read"); await s.disabled("to-inbox");
    await s.disabled("mark-unread", false); await s.disabled("archive", false);
  } },
  { name: "to-inbox moves archived threads back", async run(s) {
    await opened(s);
    await folder(s, "archive");
    await s.check("● Eli");
    await s.click("to-inbox");
    await s.shows([3]);
    await s.counts(3, 0);
    await s.see("last-change", "1 moved to inbox");
    await s.accept("moveThreads:[4],inbox");
    await s.reads();
    await folder(s, "inbox");
    await s.shows([8, 7, 6, 5, 4]);
  } },
  { name: "a declined change goes back and shows the change error", async run(s) {
    await opened(s);
    await s.check("● Cara");
    await s.click("archive");
    await s.decline("moveThreads:[6],archive", "no access");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.counts(2, 1);
    await s.see("change-error", "change error: no access");
    await s.notSee("last-change", "archived");
  } },

  // undo
  { name: "undo puts the threads back", async run(s) {
    await opened(s);
    await s.check("● Ann", "Ben");
    await s.click("archive");
    await s.accept("moveThreads:[8,7],archive");
    await s.reads();
    await s.click("undo");
    await s.shows([8, 7, 6, 5], { over: { 8: { folder: "inbox" }, 7: { folder: "inbox" } } });
    await s.counts(2, 1);
    await s.notSee("last-change", "archived");
    await s.accept("moveThreads:[8,7],inbox");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.upToDate();
  } },

  // the open thread
  { name: "opening an unread thread shows its messages and marks it read", async run(s) {
    await opened(s);
    await s.clickText("row", "Ann");
    await s.see("thread", "loading thread");
    await s.inAir("setUnread:[8],false");
    await s.shows([8, 7, 6, 5], { over: { 8: { unread: false } } });
    await s.counts(1, 1);
    await s.reads();
    await s.see("thread", "Budget for May", "in inbox");
    await s.rows("message", ["Ann: Here is the budget"]);
    await s.accept("setUnread:[8],false");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.counts(1, 1);
    await s.notSee("last-change", "marked");
  } },
  { name: "opening a read thread asks for no change", async run(s) {
    await opened(s);
    await openThread(s, "Ben");
    await s.rows("message", ["Ben: Noon?", "Me: Sure"]);
    await s.noneInAir("setUnread");
  } },
  { name: "a thread that fails shows its error, and retry-thread asks again", async run(s) {
    await opened(s);
    await s.clickText("row", "Ben");
    await s.fail("fetchThread:7", "offline");
    await s.see("thread", "thread error: offline");
    await s.shows([8, 7, 6, 5]);
    await s.click("retry-thread");
    await s.reads();
    await s.rows("message", ["Ben: Noon?", "Me: Sure"]);
  } },
  { name: "keep-unread marks the open thread unread and closes it", async run(s) {
    await opened(s);
    await openThread(s, "Ben");
    await s.click("keep-unread");
    await s.see("thread", "select a thread");
    await s.inAir("setUnread:[7],true");
    await s.counts(3, 1);
    await s.accept("setUnread:[7],true");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
  } },
  { name: "archive-open archives the open thread and closes it", async run(s) {
    await opened(s);
    await openThread(s, "Ben");
    await s.click("archive-open");
    await s.see("thread", "select a thread");
    await s.shows([8, 6, 5]);
    await s.see("last-change", "1 archived");
    await s.accept("moveThreads:[7],archive");
    await s.reads();
    await s.shows([8, 6, 5]);
  } },

  // keeping up
  { name: "new mail shows by itself", async run(s) {
    await opened(s);
    await s.outside(box => box.threads.push({ id: 9, from: "Gus", subject: "Parking", at: 90, unread: true, folder: "inbox", messages: [] }));
    await s.notSee("threads", "loading");
    await s.reads();
    await s.shows([9, 8, 7, 6, 5]);
    await s.counts(3, 1);
    await s.upToDate();
  } },
  { name: "an update that fails keeps what is on screen and says so; retry-update tries again", async run(s) {
    await opened(s);
    await s.outside(box => { box.get(7).unread = true; });
    await s.fail("fetchThreads:inbox", "offline");
    await s.reads();
    await s.rows("row", ["● Ann · Budget for May", "Ben · Lunch on Friday", "● Cara · Launch plan", "Dev · Old invoices"]);
    await s.see("status", "can't update: offline");
    await s.click("retry-update");
    await s.reads();
    await s.shows([8, 7, 6, 5]);
    await s.counts(3, 1);
    await s.upToDate();
  } },
]);
