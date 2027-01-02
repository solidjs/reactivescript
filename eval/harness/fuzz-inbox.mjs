// The inbox's timing fuzzer (2027-01-02). No per-app tests: a seeded random session of user moves, answers (landed or
// failed, in any order) and changes made by other people, against a fake server that keeps the truth, checked by
// oracles every inbox app must pass whatever the agent built. The brief is tasks/inbox/brief-plain.md.
//
// The server handles changes in the order they were sent, whichever is answered first. Whether it will accept one is
// decided when it is sent. A read is answered with the mailbox as it is when the answer lands, or as it was when the
// app last asked.
//
// Every frame:
// - agree: the open folder's count is its number of unread rows, and the open thread's folder is its row's, unless
//   `status` says "updating" or "can't update".
// - change: a thread shows the last change made to it while that one is unanswered, and also once it was accepted,
//   whatever else is out (until someone else changes the thread).
// - checks: `selected` counts the checked boxes, and each bulk button is enabled exactly when it would change something.
// - search: rows match the query `results-for` names; while the input holds another query, `searching…` or an error shows.
// - thread: the messages shown are the shown thread's.
// Per move:
// - call: a click makes the one call the brief describes, and a bulk click unchecks every row.
// - last-change: reads what the click did; gone after `undo`.
// - gone: someone else's change, or an update that fails, leaves what was on screen (no `loading`, no empty list).
// Settled (nothing in the air, nothing queued, `status` clear):
// - lists, results, counts and the open thread are the server's; `last-change` and `change-error` are as the brief says
//   (an error is gone after an accepted change that was made once the error was there).
// At the end every retry is clicked, reads stop failing, and both folders are looked at.
// Allowances, the same for every arm:
// - Changes that overlap may settle together: a declined one is looked at only when none is waiting.
// - Queued writes are fine (Ryan, 2026-12-22): while a click's write hasn't been sent, the change oracle is off, and the
//   app is settled only when idle for 300 ms.
// - What a click on content that says `loading` should do is open: the fuzzer doesn't act on it.
// Usage: node harness/fuzz-inbox.mjs <dir> [--seeds N] [--steps N] [--from S] [--json out.json] [--log]
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "./build.mjs";
import { launch, serve } from "./driver.mjs";
import { Mailbox, rowText } from "../tasks/inbox/fixtures.mjs";

const norm = s => (s ?? "").replace(/\s+/g, " ").trim();
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const isWrite = k => /^(setUnread|moveThreads):/.test(k);
const parse = key => { const m = key.match(/^(setUnread|moveThreads):(\[[\d,]*\]),(.+)$/); return m && { field: m[1] === "setUnread" ? "unread" : "folder", ids: JSON.parse(m[2]), to: m[1] === "setUnread" ? m[3] === "true" : m[3] }; };
const other = f => (f === "inbox" ? "archive" : "inbox");
const LABEL = { inbox: "Inbox", archive: "Archive" };
const QUERIES = ["budget", "a", "team", "zebra", "lunch", "", ""];
const SENDERS = ["Gus", "Hal", "Ivy", "Jon", "Kim", "Lou", "Mia", "Ned", "Oli", "Pam", "Quin", "Rae", "Sam", "Tia"];

async function session(browser, url, seed, steps, log) {
  const r = rng(seed); const pick = xs => xs[Math.floor(r() * xs.length)];
  const page = await browser.newPage();
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  const settle = () => page.waitForTimeout(60);
  const sel = id => `[data-testid="${id}"]`;
  const box = new Mailbox();
  const ui = { folder: "inbox", q: "", open: null, last: null };
  const sent = [];                 // {key, field, ids, to, n, state: "air" | "accepted" | "declined", fate, handled, answered}
  const touched = new Map();       // `${id}.${field}` -> time someone else last changed it
  const snaps = new Map();         // read key -> {count, answer as of the last ask}
  let time = 0, queued = 0, nextId = 9, answers = 0;
  const trail = [], found = [];
  const note = (kind, detail) => { if (!found.length) found.push({ seed, step: trail.length, kind, detail, trail: [...trail] }); };
  const inAir = () => sent.filter(w => w.state === "air");

  /** everything the oracles look at, read in one go */
  const look = () => page.evaluate(() => {
    const all = id => [...document.querySelectorAll(`[data-testid="${id}"]`)], n = s => (s ?? "").replace(/\s+/g, " ").trim();
    const text = id => { const e = all(id)[0]; return e ? n(e.textContent) : null; };
    const visible = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
    const on = id => { const e = all(id)[0]; return !!e && visible(e) && !e.disabled; };
    const flights = globalThis.__flights;
    return {
      pending: flights.pending(), counts: Object.fromEntries(flights.pending().map(k => [k, flights.count(k)])),
      rows: all("row").map(e => n(e.textContent)), checks: all("check").map(e => !!e.checked),
      threads: text("threads") ?? "", thread: text("thread") ?? "", messages: all("message").map(e => n(e.textContent)),
      status: text("status") ?? "", inbox: text("folder-inbox"), archive: text("folder-archive"), selected: text("selected"),
      resultsFor: text("results-for"), last: text("last-change"), error: text("change-error"), page: n(document.body.textContent),
      input: all("search")[0]?.value ?? "",
      on: Object.fromEntries(["mark-read", "mark-unread", "archive", "to-inbox", "undo", "keep-unread", "archive-open", "retry", "retry-thread", "retry-update"].map(b => [b, on(b)])),
    };
  });
  const byRow = t => { const m = t.match(/^(● )?(.*?)( · in (inbox|archive))?$/); const th = box.threads.find(x => rowText({ ...x, unread: false }) === m[2]); return { text: t, unread: !!m[1], folder: m[4] ?? null, t: th }; };
  const openShown = s => box.threads.find(t => s.messages.length && s.thread.includes(t.subject) && t.messages.some(m => s.messages.includes(`${m.from}: ${m.text}`)));

  const track = async s => {
    s ??= await look();
    for (const [k, n] of Object.entries(s.counts)) {
      if (isWrite(k)) {
        const have = sent.filter(w => w.key === k && w.state === "air");
        for (let i = have.length; i < n; i++) { sent.push({ key: k, ...parse(k), time: ++time, after: answers, state: "air", fate: have[0]?.fate ?? (r() < 0.2 ? "declined" : "accepted") }); queued = Math.max(0, queued - 1); }
      } else if (snaps.get(k)?.n !== n) snaps.set(k, { n, answer: structuredClone(box.answer(k)) });
    }
    for (const k of snaps.keys()) if (!s.counts[k]) snaps.delete(k);
    return s;
  };
  const idle = async () => { if ((await look()).pending.length) return false; await page.waitForTimeout(300); if ((await look()).pending.length) return false; queued = 0; return true; };
  const quiet = s => !/updating|can't update/.test(s.status);

  function everyFrame(s, settled) {
    if (process.env.SETTLED && !settled) return;   // only when nothing is in the air: leaves out everything that merely waits
    const rows = s.rows.map(byRow);
    const bad = rows.find(x => !x.t); if (bad) return note("row", `a row reads "${bad.text}"`);
    const names = rows.map(x => x.t.id); if (new Set(names).size !== names.length) return note("duplicate row", JSON.stringify(s.rows));
    const busy = /\bloading\b/.test(s.threads);
    const inSearch = s.resultsFor != null || rows.some(x => x.folder);
    const listOpen = !inSearch && !busy && ui.q === "" && !/error: /.test(s.threads) ? ui.folder : null;
    const folderOf = x => x.folder ?? listOpen;

    // checks
    const checked = rows.filter((_, i) => s.checks[i]);
    // before the first list there is nothing to check, and the bar may not show yet
    if (!(s.selected == null && !rows.length) && s.selected !== `${checked.length} selected`) return note("checks", `"${s.selected}" beside ${checked.length} checked box(es)`);
    const would = { "mark-read": checked.some(x => x.unread), "mark-unread": checked.some(x => !x.unread) };
    if (inSearch || listOpen) { would.archive = checked.some(x => folderOf(x) === "inbox"); would["to-inbox"] = checked.some(x => folderOf(x) === "archive"); }
    for (const [b, w] of Object.entries(would)) if (s.on[b] !== w) return note("checks", `[${b}] is ${s.on[b] ? "enabled" : "disabled"} with ${JSON.stringify(checked.map(x => x.text))} checked${listOpen ? ` in ${listOpen}` : ""}`);

    // search
    const q = ui.q.trim().toLowerCase();
    if (s.resultsFor != null) {
      const shown = s.resultsFor.match(/^results for "(.*)"$/)?.[1];
      if (shown == null) return note("search", `results-for reads "${s.resultsFor}"`);
      const wrong = rows.find(x => !`${x.t.from} ${x.t.subject}`.toLowerCase().includes(shown.toLowerCase())); if (wrong) return note("search", `"${wrong.text}" under ${s.resultsFor}`);
      if (q !== "" && shown.toLowerCase() !== q && !/searching…|error: /.test(s.page)) return note("search", `the input holds "${ui.q}", the rows answer "${shown}", and nothing says so`);
    } else if (q !== "" && !/searching…|error: |loading/.test(s.page)) return note("search", `the input holds "${ui.q}" and neither its results nor "searching…" show`);
    if (q === "" && inSearch && !busy) return note("search", `the input is empty and results show: ${JSON.stringify(s.rows)}`);

    // the last change made to a thread
    const must = new Map();
    if (!queued) for (const w of sent) for (const id of w.ids) must.set(`${id}.${w.field}`, w);
    for (const [k, w] of [...must]) {
if (w.state === "air" || (w.state === "accepted" && !(touched.get(k) > w.time))) must.set(k, w); else must.delete(k);
    }
    for (const [k, { to, state }] of must) {
      const [idt, field] = k.split("."); const id = Number(idt); const x = rows.find(y => y.t.id === id), t = box.get(id);
      const what = `${t.from} was ${field === "unread" ? (to ? "marked unread" : "marked read") : `moved to ${to}`} and the server ${state === "air" ? "hasn't answered" : "accepted it"}`;
      if (field === "unread" && x && x.unread !== to) return note("change", `${what}; its row reads "${x.text}"`);
      if (field === "folder") {
        if (x?.folder && x.folder !== to) return note("change", `${what}; its row reads "${x.text}"`);
        if (listOpen && !x && to === listOpen) return note("change", `${what}; it isn't in the ${listOpen} list`);
        if (listOpen && x && to !== listOpen) return note("change", `${what}; it is in the ${listOpen} list`);
        const o = openShown(s); if (o?.id === id && !s.thread.includes(`in ${to}`)) return note("change", `${what}; the open thread reads "${s.thread}"`);
      }
    }

    // the places agree
    const o = openShown(s);
    if (o) {
      const theirs = o.messages.map(m => `${m.from}: ${m.text}`), alien = s.messages.find(m => !theirs.includes(m));
      if (alien) return note("thread", `"${alien}" under ${o.subject}`);
    }
    if (quiet(s)) {
      if (listOpen) {
        const n = rows.filter(x => x.unread).length, c = s[listOpen], m = c?.match(/\((\d+)\)$/);
        if (m && Number(m[1]) !== n) return note("agree", `[folder-${listOpen}] reads "${c}" beside ${n} unread row(s) ${JSON.stringify(s.rows)}`);
      }
      if (o) {
        const x = rows.find(y => y.t.id === o.id), f = s.thread.match(/\bin (inbox|archive)\b/)?.[1];
        if (x && folderOf(x) && f && folderOf(x) !== f) return note("agree", `the open thread reads "in ${f}", its row is in ${folderOf(x)}`);
        if (!x && listOpen && f === listOpen) return note("agree", `the open thread reads "in ${f}" and isn't in that list`);
      }
    }

    if (!settled || !quiet(s)) return;
    // settled: the server's
    const firstCounts = s.inbox === "Inbox";
    for (const f of ["inbox", "archive"]) { const want = `${LABEL[f]} (${box.unread(f)})`; if (!firstCounts && s[f] !== want) return note("settled: counts", `[folder-${f}] reads "${s[f]}", the server has ${box.unread(f)}`); }
    if (!/error: /.test(s.threads)) {
      const want = (q ? box.answer(`searchThreads:${ui.q}`) : box.answer(`fetchThreads:${ui.folder}`)).map(t => rowText(t, !!q));
      if (JSON.stringify(want) !== JSON.stringify(s.rows)) return note("settled: list", `shows ${JSON.stringify(s.rows)}, the server has ${JSON.stringify(want)}`);
      if (!want.length && !/nothing here/.test(s.threads)) return note("settled: list", `an empty list reads "${s.threads}"`);
    }
    if (/\bloading\b|searching…/.test(s.threads)) return note("settled: list", `nothing is in the air and [threads] reads "${s.threads}"`);
    if (ui.open == null) { if (!/select a thread/.test(s.thread)) return note("settled: thread", `nothing is open and [thread] reads "${s.thread}"`); }
    else if (!/thread error/.test(s.thread)) {
      const t = box.get(ui.open), want = t.messages.map(m => `${m.from}: ${m.text}`);
      if (JSON.stringify(want) !== JSON.stringify(s.messages) || !s.thread.includes(t.subject)) return note("settled: thread", `${t.subject} is open and [thread] reads "${s.thread}"`);
      if (!s.thread.includes(`in ${t.folder}`)) return note("settled: thread", `${t.subject} is in ${t.folder} and [thread] reads "${s.thread}"`);
    }
    const lastGone = ui.last && sent.some(w => w.time === ui.last.time && w.state === "declined"), wantLast = ui.last && !lastGone ? ui.last.text : null;
    if (wantLast ? !(s.last ?? "").includes(wantLast) : !!s.last) return note("settled: last-change", `reads ${JSON.stringify(s.last)}, the latest change is ${JSON.stringify(wantLast)}`);
    const w = sent.at(-1);
    if (w?.state === "declined" && !(s.error ?? "").includes("change error: declined")) return note("settled: error", `the last change was declined and [change-error] shows ${JSON.stringify(s.error)}`);
    if (w?.state === "accepted" && sent.every(x => x.state !== "declined" || x.answered <= w.after) && s.error) return note("settled: error", `the last change was accepted and [change-error] still shows "${s.error}"`);
  }

  async function answerOne(keys, { failReads = true } = {}) {
    const key = pick(keys);
    if (isWrite(key)) {
      const ws = inAir().filter(w => w.key === key);
      for (const w of sent) {   // in the order they were sent, this one included
        if (w.state === "air" && !w.handled) { w.handled = true; if (w.fate === "accepted") for (const id of w.ids) box.get(id)[w.field] = w.to; }
        if (w === ws.at(-1)) break;
      }
      const ok = ws[0].fate === "accepted"; answers++;
      for (const w of ws) { w.state = ws[0].fate; w.answered = answers; }
      trail.push(`${ok ? "accept" : "decline"} ${key}`);
      await page.evaluate(([k, ok, ids]) => (ok ? globalThis.__flights.land(k, { ids }) : globalThis.__flights.fail(k, "declined")), [key, ok, ws[0].ids]);
      await settle(); return;
    }
    const before = await look();
    const fail = failReads && r() < 0.12, old = !fail && r() < 0.3 && snaps.get(key);
    const value = fail ? null : old ? old.answer : box.answer(key);
    snaps.delete(key);   // the app may ask the same thing again at once: that request is answered from now on, not from the old ask
    trail.push(`${fail ? "fail" : old ? "land (as asked)" : "land"} ${key}`);
    await page.evaluate(([k, v, fail]) => (fail ? globalThis.__flights.fail(k, "offline") : globalThis.__flights.land(k, v)), [key, value, fail]);
    await settle();
    if (fail) kept(before, await look(), "an update failed");
  }
  /** what was on screen stays: for a failed update and for someone else's change */
  function kept(a, b, why) {
    const waiting = /\bloading\b|searching…|\berror: /;
    if (a.rows.length && !waiting.test(a.threads + a.page) && !b.rows.length) note("gone", `${why} and the rows went away: [threads] reads "${b.threads}"`);
    if (a.messages.length && !waiting.test(a.thread) && !b.messages.length) note("gone", `${why} and the open thread went away: [thread] reads "${b.thread}"`);
  }

  async function outside() {
    const before = await look();
    const k = pick(["mail", "mail", "mark", "move", "message"]), t = pick(box.threads);
    const at = Math.max(...box.threads.map(x => x.at)) + 10;
    if (k === "mail" && nextId - 9 < SENDERS.length) {
      const from = SENDERS[nextId - 9]; box.threads.push({ id: nextId, from, subject: pick(["Budget notes", "Team lunch", "Parking"]), at, unread: true, folder: "inbox", messages: [{ id: nextId * 10, from, text: `Hello from ${from}` }] });
      nextId++; trail.push(`outside: mail from ${from}`);
    } else if (k === "message") {
      const m = ui.open != null && r() < 0.7 ? box.get(ui.open) : t;
      m.messages.push({ id: 1000 + ++time, from: m.from, text: `More ${time}` }); m.at = at; m.unread = true; touched.set(`${m.id}.unread`, ++time); trail.push(`outside: message in ${m.from}'s`);
    } else if (k === "move") { t.folder = other(t.folder); touched.set(`${t.id}.folder`, ++time); trail.push(`outside: ${t.from}'s moved to ${t.folder}`); }
    else { t.unread = !t.unread; touched.set(`${t.id}.unread`, ++time); trail.push(`outside: ${t.from}'s marked ${t.unread ? "unread" : "read"}`); }
    await page.evaluate(() => globalThis.__mailbox.changed()); await settle();
    const after = await look();
    kept(before, after, "the mailbox changed");
    if (!/\bloading\b|\berror: /.test(before.threads) && /\bloading\b/.test(after.threads)) note("gone", `the mailbox changed and [threads] reads "${after.threads}"`);
  }

  /** the click's write: sent now, or queued behind another */
  async function expectWrite(keys, what) {
    const before = sent.length, had = inAir().length; await settle(); const s = await track();
    const fresh = sent.slice(before);
    if (!keys) { if (fresh.length && !queued) note("call", `${what} called ${fresh.map(w => w.key).join(", ")}`); return s; }
    if (!fresh.length) { if (had) queued++; else note("call", `${what} called nothing; expected ${keys}`); return s; }
    if (fresh.length > 1 || (!queued && fresh[0].key !== keys)) note("call", `${what} called ${fresh.map(w => w.key).join(", ")}; expected ${keys}`);
    return s;
  }
  const click = async (id, nth = 0) => page.locator(sel(id)).nth(nth).click({ timeout: 2000 });

  async function move() {
    const s = await look(), rows = s.rows.map(byRow);
    const busy = /\bloading\b/.test(s.threads) || (s.resultsFor == null && !rows.some(x => x.folder) && ui.q !== "");
    const stale = busy || (s.resultsFor != null && ui.q === "");
    const opts = [["folder", 2], ["search", 2], ["outside", 4]];
    if (rows.length && !stale) opts.push(["check", 7], ["open", 3]);
    if (!stale) for (const b of ["mark-read", "mark-unread", "archive", "to-inbox"]) if (s.on[b]) opts.push([b, 4]);
    if (s.on.undo) opts.push(["undo", 3]);
    if (s.messages.length && !/\bloading\b/.test(s.thread)) for (const b of ["keep-unread", "archive-open"]) if (s.on[b]) opts.push([b, 2]);
    for (const b of ["retry", "retry-thread", "retry-update"]) if (s.on[b]) opts.push([b, 2]);
    let x = r() * opts.reduce((n, [, w]) => n + w, 0), c = opts[0][0];
    for (const [k, w] of opts) { if ((x -= w) < 0) { c = k; break; } }
    const folderOf = y => y.folder ?? ui.folder;
    switch (c) {
      case "outside": return outside();
      case "folder": { const f = pick(["inbox", "archive"]); trail.push(`folder ${f}`); await click(`folder-${f}`); ui.folder = f; ui.q = ""; break; }
      case "search": { const q = pick(QUERIES); trail.push(`search "${q}"`); await page.locator(sel("search")).first().fill(q, { timeout: 2000 }); ui.q = q; break; }
      case "check": { const k = Math.floor(r() * rows.length); trail.push(`check ${rows[k].t.from}`); await click("check", k); break; }
      case "open": {
        const k = Math.floor(r() * rows.length); trail.push(`open ${rows[k].t.from}`); await click("row", k); ui.open = rows[k].t.id;
        await expectWrite(rows[k].unread ? `setUnread:[${ui.open}],false` : null, `opening ${rows[k].text}`); return;
      }
      case "mark-read": case "mark-unread": case "archive": case "to-inbox": {
        const on = rows.filter((_, i) => s.checks[i]), unread = c === "mark-unread", to = c === "archive" ? "archive" : "inbox", mark = c.startsWith("mark");
        const ids = on.filter(y => (mark ? y.unread !== unread : folderOf(y) !== to)).map(y => y.t.id);
        const text = `${ids.length} ${mark ? (unread ? "marked unread" : "marked read") : to === "archive" ? "archived" : "moved to inbox"}`;
        trail.push(c); await click(c);
        const n = sent.length, after = await expectWrite(mark ? `setUnread:[${ids}],${unread}` : `moveThreads:[${ids}],${to}`, `[${c}]`);
        ui.last = { text, ids, mark, to: mark ? unread : to, time: sent[n]?.time ?? -1 };
        if (after.selected !== "0 selected") note("call", `after [${c}], "${after.selected}"`);
        if (!(after.last ?? "").includes(text)) note("last-change", `after [${c}] on ${ids.length} thread(s) it reads ${JSON.stringify(after.last)}`);
        return;
      }
      case "undo": {
        const u = ui.last; trail.push("undo"); await click("undo"); ui.last = null;
        const after = await expectWrite(u ? (u.mark ? `setUnread:[${u.ids}],${!u.to}` : `moveThreads:[${u.ids}],${other(u.to)}`) : null, "[undo]");
        if (after.last) note("last-change", `after [undo] it reads "${after.last}"`);
        return;
      }
      case "keep-unread": case "archive-open": {
        const o = openShown(s); trail.push(`${c} ${o?.from}`); await click(c); ui.open = null; const n = sent.length;
        const after = await expectWrite(c === "archive-open" ? `moveThreads:[${o?.id}],archive` : `setUnread:[${o?.id}],true`, `[${c}]`);
        if (c === "archive-open") ui.last = { text: "1 archived", ids: [o.id], mark: false, to: "archive", time: sent[n]?.time ?? -1 };
        if (!/select a thread/.test(after.thread)) note("thread", `after [${c}], [thread] reads "${after.thread}"`);
        return;
      }
      default: trail.push(c); await click(c);
    }
    await settle();
  }

  try {
    await page.goto(url); await page.waitForFunction(() => globalThis.__flights !== undefined, null, { timeout: 5000 }).catch(() => {});
    await settle();
    for (let n = 0; n < steps && !found.length; n++) {
      const s = await track();
      if (s.pending.length && r() < 0.5) await answerOne(s.pending); else await move().catch(e => { trail.push(`(move failed: ${e.message.split("\n")[0].slice(0, 80)})`); });
      if (found.length) break;
      const at = r() < 0.3 ? await idle() : false;
      everyFrame(await track(), at);
    }
    const drain = async opts => {
      for (let guard = 0; !found.length && guard < 200; guard++) {
        const s = await track();
        if (!s.pending.length) { if (await idle()) break; continue; }
        await answerOne(s.pending, opts); everyFrame(await track(), false);
      }
    };
    await drain({});
    for (let guard = 0; !found.length && guard < 4; guard++) {
      const s = await look(); const b = ["retry-update", "retry", "retry-thread"].find(k => s.on[k]);
      if (!b) break; trail.push(b); await click(b); await settle(); await drain({ failReads: false });
    }
    if (!found.length) everyFrame(await track(), true);
    const ends = await look();
    if (!found.length && !quiet(ends)) note("settled: status", `everything was answered and [status] reads "${ends.status}"`);
    for (const f of [other(ui.folder), ui.folder]) {
      if (found.length) break;
      trail.push(`folder ${f}`); await click(`folder-${f}`); ui.folder = f; ui.q = ""; await settle(); await drain({ failReads: false }); if (!found.length) everyFrame(await track(), true);
    }
    if (errors.length && !found.length) note("page error", errors[0].slice(0, 120));
  } finally { await page.close(); }
  if (log) console.log(`seed ${seed}: ${trail.join(" ; ")}`);
  return found.slice(0, 1);
}

export async function fuzz(dir, { seeds = 20, steps = 40, from = 1, log = false } = {}) {
  const b = await build(dir);
  if (!b.ok) return { dir, build: false, seeds, violations: [] };
  const server = await serve(b.dist); let browser = await launch();
  const violations = [];
  try {
    for (let s = from; s < from + seeds; s++) {
      try { let t; violations.push(...await Promise.race([session(browser, server.url, s, steps, log), new Promise((_, rej) => { t = setTimeout(() => rej(new Error("session timed out (120 s): the page hangs")), 120000); })]).finally(() => clearTimeout(t))); }
      catch (e) { violations.push({ seed: s, step: -1, kind: "page crash", detail: e.message.split("\n")[0].slice(0, 120), trail: [] }); await browser.close().catch(() => {}); browser = await launch(); }
    }
  } finally { await browser.close(); server.close(); }
  return { dir, build: true, seeds, violations };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2); const opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const res = await fuzz(path.resolve(a[0]), { seeds: Number(opt("--seeds", 20)), steps: Number(opt("--steps", 40)), from: Number(opt("--from", 1)), log: a.includes("--log") });
  console.log(`${path.basename(res.dir)}: ${res.build ? `${res.violations.length}/${res.seeds} seeds found a hole` : "build failed"}`);
  for (const v of res.violations) console.log(`  seed ${v.seed} step ${v.step}: ${v.kind}: ${v.detail}\n    ${v.trail.join(" ; ")}`);
  if (opt("--json")) writeFileSync(opt("--json"), JSON.stringify(res, null, 2) + "\n");
}
