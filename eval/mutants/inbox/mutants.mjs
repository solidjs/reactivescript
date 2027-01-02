// Broken versions of the inbox's React reference, each a mistake an app could make. The tests must catch every one.
// Usage: node mutants/inbox/mutants.mjs <app scaffolded from the reference> <out dir>: writes one app per mutant
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const mutants = [
  ["late-answer", "an answer asked before the news is kept", "mailbox.ts", `  void client.cancelQueries({ queryKey: ["mail"] });\n`, ""],
  ["accepted-unwritten", "an accepted change shows only once everything is asked again", "mailbox.ts", "      const known = knownIn(client);\n", "      if (c.seq) return;\n      const known = knownIn(client);\n"],
  ["order", "the later of two changes stops showing when it is answered first", "mailbox.ts", `m.status === "pending" || (m.status === "success" && sent.slice(0, i).some(e => e.status === "pending" && overlap(e.c, m.c)))`, `m.status === "pending"`],
  ["no-watch", "the mailbox is never watched", "App.tsx", "  useWatch(watchMailbox);\n", "  void useWatch; void watchMailbox;\n"],
  ["watch-list-only", "news brings in the lists and not the counts", "mailbox.ts", "watch(() => askAgain(client))", `watch(() => { void client.invalidateQueries({ queryKey: ["mail", "folder"] }); })`],
  ["counts-from-server", "counts don't include changes that wait", "mailbox.ts", "counts: query.data && countsWith(query.data, waiting, knownIn(client))", "counts: waiting && client && query.data"],
  ["sticky-checks", "a row that left and came back is still checked", "App.tsx", "if (rows && checked.some(id => !rows.some(r => r.id === id))) setChecked(checked.filter(id => rows.some(r => r.id === id)));", ""],
  ["results-typed", "results-for names what was typed, not what the rows answer", "App.tsx", `results for "{results.q}"`, `results for "{q}"`],
  ["error-stays", "an old change error stays after a later change is accepted", "App.tsx", `started: () => setError(""),`, "started: () => {},"],
  ["last-stays", "last-change stays when its change is declined", "App.tsx", "setLast(l => (l?.seq === c.seq ? null : l));", ""],
  ["silent", "status never says updating", "App.tsx", `{updating ? "updating" : stale`, "{stale"],
  ["update-error-blank", "a failed update takes the list away", "App.tsx", "const rows = q === \"\" ? list.rows : results.rows;", "const rows = (q === \"\" ? list.query : results.query).isError ? undefined : q === \"\" ? list.rows : results.rows;"],
  ["undo-stale", "undo starts from the threads as they were before the change", "App.tsx", `rows: rows.map(r => (a.kind === "unread" ? { ...r, unread: a.to } : { ...r, folder: a.to }))`, "rows"],
  ["all-ids", "a bulk button sends every checked row", "App.tsx", "send(a, chosen.filter(r => changes(r, a)))", "send(a, chosen)"],
  ["reading-marks", "the open thread is marked read whenever it shows unread", "App.tsx", "  const main = q ===", "  if (open.thread?.unread && !change.isPending) queueMicrotask(() => send({ kind: \"unread\", to: false }, [open.thread!], false));\n  const main = q ==="],
  ["results-dont-follow", "a change doesn't show in the results", "mailbox.ts", "rows: now?.rows.map(r => all(r, waiting))", "rows: waiting && now?.rows"],
  ["thread-folder", "the open thread's folder doesn't follow a change", "mailbox.ts", "thread: query.data && all(query.data, waiting)", "thread: waiting && query.data"],
];

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [src, out] = process.argv.slice(2);
  for (const [name, , file, from, to] of mutants) {
    const dir = `${out}/${name}`; rmSync(dir, { recursive: true, force: true }); cpSync(src, dir, { recursive: true, verbatimSymlinks: true });
    const t = readFileSync(`${dir}/src/${file}`, "utf8"); if (!t.includes(from)) throw new Error(`${name}: not found in ${file}`);
    writeFileSync(`${dir}/src/${file}`, t.replace(from, () => to)); console.log(name);
  }
}
