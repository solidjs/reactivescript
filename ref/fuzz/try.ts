// Runs one program and trail through every runner and prints the frames side by side.
// node --experimental-strip-types --conditions=browser --conditions=development fuzz/try.ts prog.rx 'handler f("a")' 'resolve "a" 0' …
import { readFileSync } from "node:fs";
import { drive, checks, split, type Step } from "./drive.ts";
const [file, ...rows] = process.argv.slice(2);
const program = readFileSync(file, "utf8");
const d = checks(program); if (d.length) { console.log("refused:", d.join(", ")); process.exit(1); }
const trail: Step[] = rows.map(r => {
  const h = /^handler\s+(.*)$/.exec(r); if (h) return { k: "handler", src: h[1] };
  const m = /^(resolve|reject)\s+"([^"]*)"\s+([\s\S]*)$/.exec(r); if (!m) throw new Error(`bad row ${r}`);
  return { k: "land", key: m[2], reject: m[1] === "reject", value: m[3] };
});
const t = await drive(program, i => trail[i] ?? null, trail.filter(s => s.k === "handler").map(s => (s as { src: string }).src));
if (t.skipped) console.log("skipped:", t.skipped);
for (const [i, r] of t.rows.entries()) {
  console.log(`${i} ${r.step ? (r.step.k === "handler" ? r.step.src : `${r.step.reject ? "reject" : "resolve"} ${r.step.key} ${r.step.value}`) : "mount"}   [${split(r)}]`);
  for (const [n, s] of Object.entries(r.shots)) console.log(`    ${n.padEnd(8)} ${s.frame}${s.effects ? `  {${s.effects}}` : ""}`);
}
if (rows.length + 1 !== t.rows.length) console.log(`(${rows.length + 1 - t.rows.length} landing(s) not open, dropped)`);
process.exit(0);
