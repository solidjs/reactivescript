// Random .rx programs for the differential fuzzer (fuzz/run.ts). A program is drawn as a set of feature choices
// (`Features`), then printed; the shrinker turns features off one at a time and reprints, so a mismatch shrinks to the
// features it needs before any line is cut.
//
// Every program is one component over a list of records `{ id, t }` (the "list" question, or a seeded source), with
// actions that guess, write, await their own fetch and re-ask, and a view of loading/errored regions, probes and rows.
// The handler pool calls those actions with fresh fetch keys, so each call has a flight of its own to land.

export type Rng = () => number;
export function rng(seed: number): Rng {                     // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const chance = (r: Rng, p: number) => r() < p;

export type ActionKind = "rename" | "add" | "remove" | "flip";
export type Act = {
  kind: ActionKind;
  guess: "none" | "path" | "whole";        // how the action shows its write now (path: `guess items[i].t := …`)
  write: boolean;                          // the plain write after the await (a client-owned or seeded list only)
  refresh: "none" | "inTry" | "after";     // `refresh` the list's question at the end of the try, or after try/catch
  err: "none" | "plain" | "guess";         // an error source: cleared at the start (plainly, or with a guess), set in the catch
  affects: boolean;                        // `affects items`: pending? is true until the change commits
  pending: boolean;                        // a `busy` source the action guesses true (AC-3 over a plain source)
};
export type Features = {
  base: "question" | "layer" | "seeded";   // `source items = await fetch("list")`; `server = await …` + `source items = server`; `source items := […]`
  keyed: boolean;
  total: boolean; names: boolean; shown: boolean; count: boolean;    // equations over the list
  detail: boolean;                         // `source sel := 1` + `detail = await fetch(\`item ${sel}\`)`
  detailOn: boolean;                       // the detail under `loading on(sel)` (else a plain loading)
  errored: boolean; loading: boolean;
  probe: boolean;                          // `pending? items`
  latest: boolean;                         // `latest names`
  rows: boolean;                           // `for r in …` with a row view
  rowProbe: boolean;                       // a row reads `pending? r.t`
  effect: boolean;                         // an effect logging the total
  acts: Act[];
};

export function draw(r: Rng): Features {
  const base = pick(r, ["question", "question", "layer", "seeded"] as const);
  const acts: Act[] = [];
  const kinds: ActionKind[] = ["rename", "add", "remove", "flip"];
  const n = 1 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const kind = kinds.splice(Math.floor(r() * kinds.length), 1)[0];
    acts.push({
      kind,
      guess: pick(r, ["none", "path", "whole", "whole"] as const),
      write: base !== "question" && chance(r, 0.6),
      refresh: base === "seeded" ? "none" : pick(r, ["none", "inTry", "after", "after"] as const),
      err: pick(r, ["none", "plain", "guess"] as const),
      affects: chance(r, 0.2),
      pending: chance(r, 0.3),
    });
  }
  return {
    base, keyed: chance(r, 0.7),
    total: chance(r, 0.6), names: chance(r, 0.7), shown: chance(r, 0.3), count: chance(r, 0.3),
    detail: chance(r, 0.35), detailOn: chance(r, 0.5),
    errored: chance(r, 0.85), loading: chance(r, 0.8), probe: chance(r, 0.5), latest: chance(r, 0.3),
    rows: chance(r, 0.7), rowProbe: chance(r, 0.3), effect: chance(r, 0.2),
    acts,
  };
}

/** The ways to turn one feature off (or simplify it), for the shrinker. Each returns a smaller Features, or null. */
export function simplifications(f: Features): Features[] {
  const out: Features[] = [];
  const set = (patch: Partial<Features>) => out.push({ ...f, ...patch });
  for (const k of ["total", "names", "shown", "count", "detail", "detailOn", "errored", "loading", "probe", "latest", "rows", "rowProbe", "effect", "keyed"] as const)
    if (f[k]) set({ [k]: false } as Partial<Features>);
  if (f.base === "layer") set({ base: "question" });
  f.acts.forEach((a, i) => {
    const acts = (b: Act | null) => ({ acts: b ? f.acts.map((x, j) => j === i ? b : x) : f.acts.filter((_, j) => j !== i) });
    if (f.acts.length > 1) set(acts(null));
    if (a.guess !== "none") set(acts({ ...a, guess: "none" }));
    if (a.guess === "path") set(acts({ ...a, guess: "whole" }));
    if (a.write) set(acts({ ...a, write: false }));
    if (a.refresh !== "none") set(acts({ ...a, refresh: "none" }));
    if (a.refresh === "inTry") set(acts({ ...a, refresh: "after" }));
    if (a.err !== "none") set(acts({ ...a, err: "none" }));
    if (a.err === "guess") set(acts({ ...a, err: "plain" }));
    if (a.affects) set(acts({ ...a, affects: false }));
    if (a.pending) set(acts({ ...a, pending: false }));
  });
  return out;
}

// ---------------------------------------------------------------- printing

const SEED = `[{ id: 1, t: "a" }, { id: 2, t: "b" }]`;

function actionText(a: Act, f: Features): string {
  const L: string[] = [];
  const params = a.kind === "add" ? "k, id, t" : a.kind === "remove" ? "k, id" : a.kind === "flip" ? "k" : "k, id, t";
  L.push(`  action ${a.kind}(${params}) {`);
  if (a.err !== "none") { L.push(`    err := ""`); if (a.err === "guess") L.push(`    guess err := ""`); }
  if (a.pending) L.push(`    guess busy := true`);
  if (a.affects) L.push(`    affects items`);
  L.push(`    try {`);
  // the write, as a function of the list (whole) or of one row (path)
  const whole =
    a.kind === "rename" ? `xs => xs.map(r => r.id === id ? { ...r, t: t } : r)`
    : a.kind === "add" ? `xs => [...xs, { id: id, t: t }]`
    : a.kind === "remove" ? `xs => xs.filter(r => r.id !== id)`
    : `xs => xs.toReversed()`;
  const pathable = a.kind === "rename";
  if (a.guess === "path" && pathable) {
    L.push(`      let i = items.findIndex(r => r.id === id)`);
    L.push(`      if (i >= 0) { guess items[i].t := t }`);
  } else if (a.guess !== "none") L.push(`      guess items := ${whole}`);
  L.push(`      await fetch(k)`);
  if (a.write) L.push(`      items := ${whole}`);
  if (a.refresh === "inTry") L.push(`      refresh ${refreshTarget(f)}`);
  L.push(`    } catch (e) {`);
  if (a.err !== "none") L.push(`      err := e.message`);
  L.push(`    }`);
  if (a.refresh === "after") L.push(`    refresh ${refreshTarget(f)}`);
  L.push(`  }`);
  return L.join("\n");
}
const refreshTarget = (f: Features) => f.base === "layer" ? "server" : "items";

export function print(f: Features): string {
  const L: string[] = [];
  const key = f.keyed ? " key id" : "";
  L.push(`export default component App() {`);
  if (f.base === "question") L.push(`  source items${key} = await fetch("list")`);
  else if (f.base === "layer") { L.push(`  server = await fetch("list")`); L.push(`  source items${key} = server`); }
  else L.push(`  source items${key} := ${SEED}`);
  if (f.acts.some(a => a.err !== "none")) L.push(`  source err := ""`);
  if (f.acts.some(a => a.pending)) L.push(`  source busy := false`);
  if (f.detail) { L.push(`  source sel := 1`); L.push(`  detail = await fetch(\`item \${sel}\`)`); }
  if (f.total) L.push(`  total = items.length`);
  if (f.names || f.latest) L.push(`  names = items.map(r => r.t).join(",")`);
  if (f.shown) L.push(`  shown = items.filter(r => r.t !== "x")`);
  if (f.count) L.push(`  count = items.filter(r => r.id > 1).length`);
  if (f.effect && f.total) L.push(`  effect (total) { log(\`total \${$0}\`) }`);
  for (const a of f.acts) L.push(actionText(a, f));
  L.push("");
  // the view
  const inner: string[] = [];
  const bits: string[] = [];
  if (f.total) bits.push(`n{total}`);
  if (f.names) bits.push(`[{names}]`);
  if (f.count) bits.push(`c{count}`);
  if (f.probe) bits.push(`{pending? items ? "~" : ""}`);
  if (f.latest) bits.push(`L{latest names}`);
  inner.push(`<p>{items.length >= 0 ? "#" : ""}${bits.join(" ")}</p>`);   // `#`: the list is on screen (fuzz/run.ts calls actions only then)
  if (f.rows) {
    const list = f.shown ? "shown" : "items";
    inner.push(`<ul>{for r in ${list} { <li>{r.id}:{r.t}${f.rowProbe ? `{pending? r.t ? "*" : ""}` : ""}</li> }}</ul>`);
  }
  let body = inner.join("\n      ");
  if (f.loading) body = `{loading fallback { <p>loading</p> } {\n      ${body}\n    }}`;
  if (f.errored) body = `{errored fallback(e) { <p>error {e.message}</p> } {\n    ${body}\n  }}`;
  let det = "";
  if (f.detail) {
    det = `<p>{detail}</p>`;
    det = f.detailOn ? `{loading on(sel) fallback { <p>dl</p> } { ${det} }}` : `{loading fallback { <p>dl</p> } { ${det} }}`;
    det = `{errored fallback(e) { <p>de {e.message}</p> } { ${det} }}`;
  }
  L.push(`  <main>`);
  if (f.acts.some(a => a.err !== "none")) L.push(`    <b>{err}</b>`);
  if (f.acts.some(a => a.pending)) L.push(`    <i>{busy ? "busy" : ""}</i>`);
  L.push(`    ${body}`);
  if (det) L.push(`    ${det}`);
  L.push(`  </main>`);
  L.push(`}`);
  return L.join("\n");
}

// ---------------------------------------------------------------- handler calls and answers

let keySeq = 0;
export function resetKeys() { keySeq = 0; }
export function handlerCall(r: Rng, f: Features): string {   // `sel := …` needs nothing shown; an action call needs the list on screen (`#`)
  const opts: string[] = [];
  for (const a of f.acts) {
    const k = `"${a.kind[0]}${++keySeq}"`;
    const id = a.kind === "add" ? 4 + keySeq : 1 + Math.floor(r() * 4), t = pick(r, ["p", "q", "x", "z"]);
    opts.push(a.kind === "add" ? `${a.kind}(${k}, ${id}, "${t}")` : a.kind === "remove" ? `${a.kind}(${k}, ${id})` : a.kind === "flip" ? `${a.kind}(${k})` : `${a.kind}(${k}, ${id}, "${t}")`);
  }
  if (f.detail) opts.push(`sel := ${1 + Math.floor(r() * 3)}`);
  return pick(r, opts);
}
export function listAnswer(r: Rng): string {
  const rows: string[] = [];
  for (let id = 1; id <= 4; id++) if (chance(r, 0.55)) rows.push(`{ id: ${id}, t: "${pick(r, ["a", "b", "p", "q", "x"])}" }`);
  return `[${rows.join(", ")}]`;
}
export function answer(r: Rng, key: string): { reject: boolean; value: string } {
  if (chance(r, 0.25)) return { reject: true, value: `"no ${key}"` };
  if (key === "list") return { reject: false, value: listAnswer(r) };
  if (key.startsWith("item ")) return { reject: false, value: `"D${key.slice(5)}${pick(r, ["", "'"])}"` };
  return { reject: false, value: `0` };
}
