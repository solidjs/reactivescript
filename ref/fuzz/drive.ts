// Drives one program through the interpreter, the oracle and the compiled module in lockstep (fuzz/run.ts).
// A trail is the steps after mount: a handler row, or the landing of one open flight. Each runner reports a frame
// (the last of the step's chain, effects joined) or what it threw.
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseScenario, moduleSet, type Scenario } from "../src/scenario.ts";
import { parseStmts } from "../src/parse.ts";
import { checkModules } from "../src/check.ts";
import { inferredAction } from "../src/infer.ts";
import { Runtime } from "../src/runtime.ts";
import { Oracle, flush as oflush, resetErrorHalt as oreset, Unsupported } from "../oracle/lower.ts";
import { compileDynamic, compileDynamicExpr, CompileError } from "../compile/emit.ts";
import { createApp, flush } from "../compile/rt.ts";
import { build } from "../compile/lowered.ts";
import { resetErrorHalt } from "@solidjs/signals";

process.on("unhandledRejection", () => {});
export type Step = { k: "handler"; src: string } | { k: "land"; key: string; reject: boolean; value: string };
export type Shot = { frame: string; effects: string };
export const RUNNERS = ["interp", "oracle", "compiled"] as const;
export type RunnerName = typeof RUNNERS[number];
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const tick = () => new Promise(r => setTimeout(r, 0));
const outDir = fileURLToPath(new URL("./.out/", import.meta.url)); mkdirSync(outDir, { recursive: true });
let seq = 0;

interface Runner {
  mount(): Promise<Shot>;
  step(s: Step): Promise<Shot>;
  open(): Set<string>;
  dispose(): void;
}
const thrown = (e: unknown): Shot => ({ frame: `THROW ${(e as Error)?.message ?? String(e)}`.slice(0, 160), effects: "" });

function interp(sc: Scenario): Runner {
  const rt = new Runtime(moduleSet(sc, sc.program));
  const shot = (xs: { frame: string; effects: string[] }[]): Shot => xs.length ? { frame: norm(xs[xs.length - 1].frame), effects: xs.flatMap(x => x.effects).join("; ") } : { frame: "NO INSTANT", effects: "" };
  return {
    async mount() { try { return shot(rt.step([])); } catch (e) { return thrown(e); } },
    async step(s) {
      try {
        if (s.k === "handler") return shot(rt.handler(parseStmts(s.src)));
        const ve = parseStmts(s.value)[0]; const v = ve.k === "expr" ? rt.runStmts([ve], (rt as any).virtualScope(), new Map()) : undefined;
        return shot(rt.land(`"${s.key}"`, v, s.reject));
      } catch (e) { return thrown(e); }
    },
    open() { return new Set([...rt.flights.values()].filter(f => f.state === "pending").map(f => f.key)); },
    dispose() {},
  };
}

function solidish(kind: "oracle" | "compiled", sc: Scenario, handlers: string[]): Runner | Promise<Runner> {
  const landed = new WeakSet<object>();
  const settle = async (fl: () => void) => { await tick(); fl(); await tick(); fl(); };
  if (kind === "oracle") {
    oreset(); Unsupported.last = "";
    const o = new Oracle(moduleSet(sc, sc.program), handlers.map(h => { try { return parseStmts(h); } catch { return []; } }));
    const root = () => (o as any).rootScope;
    const shot = (before: number): Shot => { let e = ""; if (o.asyncError) { e = ` !action: ${(o.asyncError as Error)?.message}`; o.asyncError = null; } return { frame: norm(o.frame()) + e, effects: o.log.slice(before).join("; ") }; };
    return {
      async mount() { try { oflush(); await settle(oflush); return shot(0); } catch (e) { return thrown(e); } },
      async step(s) {
        const before = o.log.length;
        try {
          if (s.k === "handler") { const body = parseStmts(s.src); o.runStmts(inferredAction(body) ? [{ k: "action" as const, body }] : body, root(), new Map()); oflush(); await settle(oflush); }
          else {
            const ve = parseStmts(s.value)[0]; const v = ve.k === "expr" ? o.ev(ve.e, root()) : undefined;
            const f = o.flights.get(s.key)!; landed.add(f);
            if (s.reject) f.reject(v instanceof Error ? v : new Error(String(v))); else f.resolve(v);
            await settle(oflush);
          }
          return shot(before);
        } catch (e) { return thrown(e); }
      },
      open() { return new Set([...o.flights.entries()].filter(([, f]) => !landed.has(f)).map(([k]) => k)); },
      dispose() { try { o.dispose(); } catch {} oreset(); },
    };
  }
  return (async () => {
    resetErrorHalt();
    const out = build(sc, sc.program, handlers); const views = out.views("universal");
    const dir = `${outDir}p${process.pid}.${++seq}/`; mkdirSync(dir, { recursive: true });
    const local = JSON.stringify(fileURLToPath(new URL("../compile/server-functions-local.ts", import.meta.url)));
    for (const [name, js] of views) writeFileSync(dir + name, js.replaceAll('"@solidjs/web/server-functions"', local));
    const app = createApp();
    const main = (await import(pathToFileURL(dir + out.entry).href)).default;
    let dispose = () => {};
    const shot = (before: number): Shot => { let e = ""; if (app.asyncError) { e = ` !action: ${(app.asyncError as Error)?.message}`; app.asyncError = null; } return { frame: norm(app.frame()) + e, effects: app.log.slice(before).join("; ") }; };
    return {
      async mount() { try { dispose = app.mount(main(app)); flush(); await settle(flush); return shot(0); } catch (e) { return thrown(e); } },
      async step(s) {
        const before = app.log.length;
        try {
          if (s.k === "handler") { new Function("__rt", "__B", compileDynamic(parseStmts(s.src)))(app, app.B); flush(); await settle(flush); }
          else {
            const ve = parseStmts(s.value)[0];
            const v = ve.k === "expr" ? new Function("__rt", "__B", `return ${compileDynamicExpr(ve.e)};`)(app, app.B) : undefined;
            const f = app.flights.get(s.key)!; landed.add(f);
            if (s.reject) f.reject(v instanceof Error ? v : new Error(String(v))); else f.resolve(v);
            await settle(flush);
          }
          return shot(before);
        } catch (e) { return thrown(e); }
      },
      open() { return new Set([...app.flights.entries()].filter(([, f]) => !landed.has(f)).map(([k]) => k)); },
      dispose() { try { dispose(); } catch {} resetErrorHalt(); },
    };
  })();
}

export function scenarioOf(program: string): Scenario {
  return parseScenario("fuzz", "## Program\n\n```rx\n" + program + "\n```\n", fileURLToPath(new URL("../../scenarios/", import.meta.url)));
}

/** The checker's diagnostics for a program (a parse error is one); empty: it runs. */
export function checks(program: string): string[] {
  try { return checkModules(moduleSet(scenarioOf(program), program)).diags.map(d => `${d.code} (${d.rule}) line ${d.line}`); } catch (e) { return [`PARSE ${(e as Error).message}`]; }
}

export type Row = { step: Step | null; shots: Record<RunnerName, Shot>; open: Record<RunnerName, string[]> };
export type Trace = { rows: Row[]; skipped: string | null };

/** Run a program. `choose` picks the next step from the flights open in every runner, or returns null to stop; for a
 *  replay it returns the recorded steps, and a landing that is not open everywhere is dropped (not run). */
export async function drive(program: string, choose: (i: number, open: string[], last: Row) => Step | null | "skip", handlers: string[], only: readonly RunnerName[] = RUNNERS): Promise<Trace> {
  const sc = scenarioOf(program);
  const rs = {} as Record<RunnerName, Runner>;
  try {
    for (const n of only) rs[n] = n === "interp" ? interp(sc) : await solidish(n, sc, handlers);
  } catch (e) {
    for (const n of only) rs[n]?.dispose();
    if (e instanceof CompileError) return { rows: [], skipped: `not compiled: ${e.message}` };
    if ((e as Error)?.name === "Unsupported") return { rows: [], skipped: `oracle unsupported: ${(e as Error).message}` };
    return { rows: [], skipped: `setup: ${(e as Error).message}` };
  }
  const rows: Row[] = [];
  const openOf = () => Object.fromEntries(only.map(n => [n, [...rs[n].open()].sort()])) as Record<RunnerName, string[]>;
  try {
    const m = {} as Record<RunnerName, Shot>; for (const n of only) m[n] = await rs[n].mount();
    rows.push({ step: null, shots: m, open: openOf() });
    for (let i = 0; ; i++) {
      const open = rows[rows.length - 1].open; const common = open[only[0]].filter(k => only.every(n => open[n].includes(k)));
      const s = choose(i, common, rows[rows.length - 1]); if (s === null) break; if (s === "skip") continue;
      if (s.k === "land" && !common.includes(s.key)) continue;
      const shots = {} as Record<RunnerName, Shot>; for (const n of only) shots[n] = await rs[n].step(s);
      rows.push({ step: s, shots, open: openOf() });
    }
  } finally { for (const n of only) rs[n].dispose(); }
  return { rows, skipped: null };
}

export const stepText = (s: Step | null) => !s ? "mount" : s.k === "handler" ? `handler \`${s.src}\`` : `${s.reject ? "reject" : "resolve"} "${s.key}" ${s.value}`;
const same = (a: Shot, b: Shot) => a.frame === b.frame && a.effects === b.effects;
/** How the runners split at a row: groups of runners showing the same, e.g. "interp | oracle=compiled". */
export function split(r: Row): string {
  const groups: RunnerName[][] = [];
  for (const n of Object.keys(r.shots) as RunnerName[]) { const g = groups.find(g => same(r.shots[g[0]], r.shots[n])); if (g) g.push(n); else groups.push([n]); }
  return groups.map(g => g.join("=")).join(" | ");
}
export const threw = (r: Row) => Object.values(r.shots).some(s => s.frame.startsWith("THROW") || s.frame.includes("!action"));
/** An action call needs the list on screen (`#`), as a button inside its regions would (R-8, AC-3a). */
export const ready = (src: string, last: Row) => src.startsWith("sel") || last.shots.interp.frame.includes("#");
/** Which pairs of runners disagree, first row where they do. */
export function verdict(t: Trace): { at: number; pairs: string } | null {
  for (let i = 0; i < t.rows.length; i++) {
    const s = t.rows[i].shots; const names = Object.keys(s) as RunnerName[];
    const pairs: string[] = [];
    for (let a = 0; a < names.length; a++) for (let b = a + 1; b < names.length; b++) if (!same(s[names[a]], s[names[b]])) pairs.push(`${names[a]}≠${names[b]}`);
    if (pairs.length) return { at: i, pairs: pairs.join(",") };
  }
  return null;
}
