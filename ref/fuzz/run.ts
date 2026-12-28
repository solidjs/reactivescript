// Differential fuzzer: random programs (fuzz/gen.ts) run in lockstep through the interpreter, the oracle and the
// compiled module (fuzz/drive.ts); any frame on which they disagree is saved under fuzz/.found/ for fuzz/shrink.ts.
// node --experimental-strip-types --conditions=browser --conditions=development fuzz/run.ts [from] [count]
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { rng, draw, print, handlerCall, answer, resetKeys } from "./gen.ts";
import { drive, checks, verdict, split, ready, type Step, type Row } from "./drive.ts";

const from = Number(process.argv[2] ?? 1), count = Number(process.argv[3] ?? 50);
const found = fileURLToPath(new URL("./.found/", import.meta.url)); mkdirSync(found, { recursive: true });
const refused = new Map<string, number>(); let ran = 0, skipped = 0, bad = 0;

export function trailFor(seed: number, f: ReturnType<typeof draw>) {
  const r = rng(seed * 7919 + 1); resetKeys();
  const handlers = Array.from({ length: 4 + Math.floor(r() * 6) }, () => handlerCall(r, f));
  let h = 0;
  // A handler calls an action only while the list is on screen (as a button inside its regions would: R-8, AC-3a);
  // until then the next landing comes first.
  const choose = (i: number, open: string[], last: Row): Step | null => {
    if (i > 24) return null;
    const ok = h < handlers.length && ready(handlers[h], last);
    if (open.length && (!ok || r() < 0.55)) { const key = open[Math.floor(r() * open.length)]; return { k: "land", key, ...answer(r, key) }; }
    if (ok) return { k: "handler", src: handlers[h++] };
    return null;
  };
  return { handlers, choose };
}

for (let seed = from; seed < from + count; seed++) {
  const f = draw(rng(seed)); const program = print(f);
  const d = checks(program);
  if (d.length) { for (const x of d) { const c = x.split(" ")[0]; refused.set(c, (refused.get(c) ?? 0) + 1); } continue; }
  const { handlers, choose } = trailFor(seed, f);
  console.log(`seed ${seed}`);
  const t = await drive(program, choose, handlers);
  if (t.skipped) { skipped++; console.log(`  skip: ${t.skipped}`); continue; }
  ran++;
  const v = verdict(t);
  if (v) {
    bad++; console.log(`  MISMATCH at row ${v.at}: ${split(t.rows[v.at])}`);
    writeFileSync(`${found}seed-${seed}.json`, JSON.stringify({ seed, features: f, program, handlers, trail: t.rows.slice(1).map(r => r.step), verdict: { ...v, split: split(t.rows[v.at]) }, rows: t.rows }, null, 1));
  }
}
console.log(`\nran ${ran}, skipped ${skipped}, mismatched ${bad}; refused by checker: ${[...refused].map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`);
process.exit(0);
