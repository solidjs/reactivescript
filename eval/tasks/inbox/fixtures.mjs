// The mailbox the tests start from, a model of the server, and the steps the tests share.

const T = (id, from, subject, at, unread, folder, messages) => ({ id, from, subject, at, unread, folder, messages });
export const mailbox = () => [
  T(8, "Ann", "Budget for May", 80, true, "inbox", [{ id: 81, from: "Ann", text: "Here is the budget" }]),
  T(7, "Ben", "Lunch on Friday", 70, false, "inbox", [{ id: 71, from: "Ben", text: "Noon?" }, { id: 72, from: "Me", text: "Sure" }]),
  T(6, "Cara", "Launch plan", 60, true, "inbox", [{ id: 61, from: "Cara", text: "Draft attached" }]),
  T(5, "Dev", "Old invoices", 50, false, "inbox", [{ id: 51, from: "Dev", text: "Filed" }]),
  T(4, "Eli", "Budget for April", 40, true, "archive", [{ id: 41, from: "Eli", text: "Final numbers" }]),
  T(3, "Fay", "Team photo", 30, false, "archive", [{ id: 31, from: "Fay", text: "Smile" }]),
];

const READ = /^(fetchThreads|fetchCounts|searchThreads|fetchThread):/;
const rowOf = ({ messages, ...r }) => r;
const matches = (t, q) => `${t.from} ${t.subject}`.toLowerCase().includes(q.trim().toLowerCase());
const parseWrite = key => {
  const m = key.match(/^(setUnread|moveThreads):(\[[\d,]*\]),(.+)$/);
  return { kind: m[1], ids: JSON.parse(m[2]), to: m[1] === "setUnread" ? m[3] === "true" : m[3] };
};

/** the server's mailbox: what it answers each read, and what a change does to it */
export class Mailbox {
  constructor() { this.threads = mailbox(); }
  get(id) { return this.threads.find(t => t.id === id); }
  sorted(f) { return this.threads.filter(f).sort((a, b) => b.at - a.at); }
  unread(folder) { return this.threads.filter(t => t.folder === folder && t.unread).length; }
  answer(key) {
    const i = key.indexOf(":"), name = key.slice(0, i), arg = key.slice(i + 1);
    if (name === "fetchThreads") return this.sorted(t => t.folder === arg).map(rowOf);
    if (name === "fetchCounts") return { inbox: this.unread("inbox"), archive: this.unread("archive") };
    if (name === "searchThreads") return this.sorted(t => matches(t, arg)).map(rowOf);
    return structuredClone(this.get(Number(arg)));
  }
  apply(key) {
    const w = parseWrite(key);
    for (const id of w.ids) { const t = this.get(id); if (w.kind === "setUnread") t.unread = w.to; else t.folder = w.to; }
    return { ids: w.ids };
  }
}

/** what a `row` reads; `found` for a search result */
export const rowText = (t, found = false) => `${t.unread ? "● " : ""}${t.from} · ${t.subject}${found ? ` · in ${t.folder}` : ""}`;

// The tests talk to `s`: the app's moves and assertions (harness/driver.mjs), and the server.
function server(app) {
  const s = Object.create(app);
  const box = s.box = new Mailbox();
  const handled = new Set();   // changes the server has handled whose answers haven't arrived
  const reads = async () => (await app.pending()).filter(k => READ.test(k));
  const writes = async () => (await app.pending()).filter(k => !READ.test(k));
  const answerAsked = async before => {   // what the app asks again once a change is answered
    for (let i = 0; i < 4; i++) {
      const now = (await reads()).filter(k => !before.has(k));
      if (!now.length) return;
      for (const k of now) await app.land(k, box.answer(k));
    }
  };
  /** answer one read with what the server holds now */
  s.read = async key => app.land(key, box.answer(key));
  /** answer every read in the air, and what the app asks next, until it asks nothing more */
  s.reads = async () => { for (let i = 0; i < 8; i++) { await app.exists("threads"); const ks = await reads(); if (!ks.length) return; for (const k of ks) if ((await app.pending()).includes(k)) await s.read(k); } };
  /** the server accepts a change, and answers what the app asks again because of it (not with `again: false`). Changes to the same threads are handled in the order they were sent. */
  s.accept = async (key, { again = true } = {}) => {
    await app.inAir(key);
    const before = new Set(await reads());
    const w = parseWrite(key);
    for (const k of await writes()) {
      if (k === key) break;
      const o = parseWrite(k);
      if (!handled.has(k) && o.kind === w.kind && o.ids.some(id => w.ids.includes(id))) { box.apply(k); handled.add(k); }
    }
    if (!handled.has(key)) box.apply(key);
    handled.delete(key);
    await app.land(key, { ids: w.ids });
    if (again) await answerAsked(before);
  };
  /** the server declines a change: none of its threads changed */
  s.decline = async (key, message) => {
    await app.inAir(key);
    if (handled.has(key)) throw new Error(`test fault: ${key} was already handled`);
    const before = new Set(await reads());
    await app.fail(key, message);
    await answerAsked(before);
  };
  /** the mailbox changes on the server, not through this app, and the app is told */
  s.outside = async change => { change(box); await app.page.evaluate(() => globalThis.__mailbox.changed()); await app.exists("threads"); };
  /** the rows on screen are these threads, as the server has them (or with `over`, {id: {unread, folder}}, laid on top) */
  s.shows = async (ids, { found = false, over = {} } = {}) => app.rows("row", ids.map(id => rowText({ ...box.get(id), ...over[id] }, found)));
  s.counts = async (inbox, archive) => { await app.eq("folder-inbox", `Inbox (${inbox})`); await app.eq("folder-archive", `Archive (${archive})`); };
  /** nothing says the app is still catching up */
  s.upToDate = async () => app.notSee("status", "updating", "can't update");
  /** the open folder's count is its number of unread rows, unless `status` says the app is catching up */
  s.agrees = async folder => {
    const st = await app.text("status") ?? ""; if (/updating|can't update/.test(st)) return;
    const rows = await app.items("row"), n = rows.filter(r => r.startsWith("●")).length;
    const c = await app.text(`folder-${folder}`), want = `${folder === "inbox" ? "Inbox" : "Archive"} (${n})`;
    if (c !== want) throw new Error(`[folder-${folder}] reads "${c}" beside ${n} unread row(s) ${JSON.stringify(rows)}, and [status] doesn't say "updating"`);
  };
  s.check = async (...names) => { for (const n of names) await app.near("row", n, "check").first().click(); await app.exists("threads"); };
  s.isChecked = async (name, want) => { await app.exists("threads"); const c = await app.near("row", name, "check").first().isChecked(); if (c !== want) throw new Error(`expected [check] beside "${name}" to be ${want ? "checked" : "unchecked"}`); };
  return s;
}
/** the tests, run against the model server */
export const withServer = tests => tests.map(t => ({ ...t, run: app => t.run(server(app)) }));

// Steps
/** the app opened, with everything it asks answered */
export async function opened(s) { await s.inAir("fetchThreads:inbox"); await s.reads(); }
/** open a thread by the start of its row, and answer everything but changes */
export async function openThread(s, row) { await s.clickText("row", row); await s.reads(); }
export async function folder(s, f) { await s.click(`folder-${f}`); await s.reads(); }
export async function search(s, q) { await s.type("search", q); await s.reads(); }
