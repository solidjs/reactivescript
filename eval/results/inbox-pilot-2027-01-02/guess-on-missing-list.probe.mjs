import { opened, withServer } from "/tmp/claude-0/snap-ib/eval/tasks/inbox/fixtures.mjs";
const go = async s => { await s.clickText("row", "Ann"); throw new Error("calls " + (await s.pending()).join(" ") + " | rows " + (await s.items("row")).join(",") + " | thread " + await s.text("thread")+" | status "+await s.text("status")); };
export default withServer([
  { name: "archive loading", async run(s) { await s.read("fetchThreads:inbox"); await s.read("fetchCounts:"); await go(s); } },
  { name: "archive failed", async run(s) { await s.read("fetchThreads:inbox"); await s.read("fetchCounts:"); await s.fail("fetchThreads:archive","offline"); await go(s); } },
  { name: "counts failed", async run(s) { await s.read("fetchThreads:inbox"); await s.read("fetchThreads:archive"); await s.fail("fetchCounts:","offline"); await go(s); } },
]);
