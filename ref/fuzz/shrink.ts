// Shrinks a mismatch saved by fuzz/run.ts to a small program and trail on which the same runners still disagree,
// and prints it as a scenario (the interpreter's frames, then each other runner's where it differs).
// node --experimental-strip-types --conditions=browser --conditions=development fuzz/shrink.ts fuzz/.found/seed-N.json [pair]
import { readFileSync, writeFileSync } from "node:fs";
import { print, simplifications, type Features } from "./gen.ts";
import { replayIn, closePool } from "./pool.ts";
import { checks, split, threw, ready, stepText, RUNNERS, type Step, type Trace, type Row } from "./drive.ts";

const file = process.argv[2];
const j = JSON.parse(readFileSync(file, "utf8")) as { features: Features; program: string; trail: Step[]; verdict: { pairs: string } };
// the same bug = the runners split the same way at the first row they disagree on, and none throws unless one did
const want = process.argv[3] ?? (j as any).verdict.split as string;
const wantThrow = (j as any).rows?.some((r: Row) => threw(r)) ?? false;
let runs = 0, hangs = 0; let trailNow: Step[] = [];
const wantHang = process.argv.includes("--hang");   // shrink a replay that never finishes instead
const HANG = { rows: [], skipped: null, hang: true } as unknown as Trace;

async function replay(program: string, trail: Step[]): Promise<Trace | null> {
  if (process.env.FUZZ_VERBOSE) writeFileSync("/tmp/fuzz-checking.rx", program);
  if (checks(program).length) return null;
  runs++;
  const t0 = Date.now(); const t = await replayIn(program, trail);
  if (process.env.FUZZ_VERBOSE) process.stderr.write(`run ${runs}: ${program.split("\n").length} lines, ${trail.length} steps, ${t === "hang" ? "HANG" : "ok"} ${Date.now() - t0}ms\n`);
  if (t === "hang") { hangs++; return wantHang ? HANG : null; }
  return t.skipped ? null : t;
}
const first = (t: Trace) => t.rows.findIndex(r => split(r).includes(" | "));
const differs = (t: Trace | null) => { if (!t) return false; if ((t as { hang?: boolean }).hang) return wantHang; const i = first(t); return i >= 0 && split(t.rows[i]) === want && (wantThrow || !t.rows.slice(0, i + 1).some(threw)); };
/** The trail as it ran (landings that were not open dropped), cut after the first row where the pair differs. */
function ran(t: Trace): Step[] {
  if ((t as { hang?: boolean }).hang) return trailNow;
  const i = first(t);
  return t.rows.slice(1, i + 1).map(r => r.step!);
}

let program = j.program, trail = j.trail, features: Features | null = j.features;
trailNow = trail; let t = await replay(program, trail);
if (!differs(t)) { console.log(`"${want}" does not reproduce`); process.exit(1); }
trail = ran(t!);

async function tryCand(p: string, tr: Step[], f: Features | null): Promise<boolean> {
  trailNow = tr;
  const x = await replay(p, tr); if (!differs(x)) return false;
  program = p; trail = ran(x!); features = f; return true;
}
for (let changed = true; changed;) {
  changed = false;
  // trail: drop chunks, then single steps
  for (let size = Math.max(1, trail.length >> 1); size >= 1; size >>= 1)
    for (let i = 0; i + size <= trail.length;) { if (await tryCand(program, [...trail.slice(0, i), ...trail.slice(i + size)], features)) changed = true; else i += size; }
  // landings: an answer simplified (a list of fewer rows)
  for (let i = 0; i < trail.length; i++) {
    const s = trail[i]; if (s.k !== "land" || s.reject || !s.value.startsWith("[")) continue;
    const rows = s.value.slice(1, -1).split(/(?<=\}),\s*/).filter(Boolean);
    for (let k = 0; k < rows.length; k++) { const v = `[${rows.filter((_, m) => m !== k).join(", ")}]`; if (await tryCand(program, trail.map((x, m) => m === i ? { ...s, value: v } : x), features)) { changed = true; break; } }
  }
  // features
  if (features) for (const g of simplifications(features)) if (await tryCand(print(g), trail, g)) { changed = true; break; }
}
// lines: once features can't shrink, cut single lines of the text
features = null;
for (let changed = true; changed;) {
  changed = false;
  const lines = program.split("\n");
  for (let i = 1; i < lines.length - 1; i++) {
    if (/^\s*[{}]\s*$|^\s*}\s*catch|^\s*try \{$|^\s*<\/?main>$/.test(lines[i])) continue;
    if (await tryCand([...lines.slice(0, i), ...lines.slice(i + 1)].join("\n"), trail, null)) { changed = true; break; }
  }
}
if (wantHang) { console.log(`HANG\n\n\`\`\`rx\n${program}\n\`\`\`\n\n${trail.map(stepText).join("\n")}`); writeFileSync(file.replace(/\.json$/, ".hang.md"), `## Program\n\n\`\`\`rx\n${program}\n\`\`\`\n\n## Trail\n\n${trail.map(s => "- " + stepText(s)).join("\n")}\n`); closePool(); process.exit(0); }
t = (await replay(program, trail))!;
const rowsMd = t.rows.map((r, i) => `| ${i} | ${stepText(r.step).replaceAll("|", "\\|")} | \`${r.shots.interp.frame}\` |${r.shots.interp.effects ? ` ${r.shots.interp.effects} |` : ""}`);
const diverge = t.rows.flatMap((r, i) => RUNNERS.filter(n => n !== "interp" && (r.shots[n].frame !== r.shots.interp.frame || r.shots[n].effects !== r.shots.interp.effects)).map(n => `- ${n} instant ${i}: \`${r.shots[n].frame}\`${r.shots[n].effects !== r.shots.interp.effects ? ` effects \`${r.shots[n].effects}\`` : ""}`));
const md = `Split: ${want}\n\n## Program\n\n\`\`\`rx\n${program}\n\`\`\`\n\n## Frames (interpreter)\n\n| instant | action | frame |\n| --- | --- | --- |\n${rowsMd.join("\n")}\n\n## Other runners where they differ\n\n${diverge.join("\n")}\n`;
const out = file.replace(/\.json$/, `.md`); writeFileSync(out, md);
console.log(md); console.log(`(${runs} runs, ${hangs} hung; ${out})`); closePool();
process.exit(0);
