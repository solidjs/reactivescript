// The runtime the compiled modules call (`__rt`). Thin wrappers over solid-js 2.0 that carry the lowering
// decisions the oracle established (ref/oracle/lower.ts): structured sources behind a signal slot (ST-1, ST-2a),
// question sources (ST-5) with an optimistic layer (AC-3), effects with an error arm (E-12) and last-received
// comparison (EF-2), actions as generators (AC-1, AC-7), provisions as context (RG-7), and a string-tree renderer
// for tests. Views are JSX that Solid's compiler lowers onto that renderer (compile/jsx.ts); the browser and the server
// runtimes are rt-web.ts and rt-server.ts.
import { primsSolid } from "./prims-solid.ts";
import { holds, reportLine } from "./holds.ts";
import { getObserver } from "@solidjs/signals";
import { Show, For, Loading, Errored, dynamicComponent } from "solid-js";
import {
  createSignal, createMemo, createEffect, createRenderEffect, createRoot, createOptimistic, createOptimisticStore, createStore, reconcile, createProjection, createDeferred,
  flush, untrack, latest, isPending, action, refresh, affects, resolve, until, onSettled, onFlush, NotReadyError, createContext, getContext, setContext, getOwner, runWithOwner, $PROXY, $RECORD, createErrorBoundary, omit,
} from "@solidjs/signals";

// 05 H-9 / Solid D-23: `isPending(fn)` judges the reads fn makes, never its return value, so `pending? x` over a structured
// value (a store, a keyed projection) reads its keys — Solid's "whole-store questions are asked through reads"
const readWhole = (v: unknown) => { if (v !== null && typeof v === "object") Reflect.ownKeys(v); return v; };
/** `latest x` (R-12) of a store is its whole value, read inside `latest` and handed out as a snapshot: a later read of a
 *  field outside `latest` would be a tracked read of the store (found by desk9-rx-7: `len(latest rows)` held a `loading on`). */
/** A store's whole value, copied by reading through the store (so a guess still in flight shows, as R-12 asks of
 *  `latest`); Solid's `deep(v)` serves the landed frame and would drop the guess (found by desk9-rx-7). */
const readCopy = (v: unknown): unknown => v === null || typeof v !== "object" ? v : Array.isArray(v) ? v.map(readCopy) : Object.fromEntries(Object.keys(v).map(k => [k, readCopy((v as any)[k])]));
/** A store or one of its rows; `merge`/`omit` views, such as props, answer `$PROXY` too, and carry a `$RECORD`. */
const isStore = (v: unknown): boolean => v !== null && typeof v === "object" && (v as any)[$PROXY] === v && (v as any)[$RECORD] === undefined;
const latestWhole = (v: unknown) => isStore(v) ? readCopy(v) : v;
/** EF-2: effect inputs compare as values: arrays and plain objects (a store's snapshot) by their contents. */
const sameInput = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  const pa = Object.getPrototypeOf(a), plain = (p: unknown) => p === Object.prototype || p === null || p === Array.prototype;
  if (pa !== Object.getPrototypeOf(b) || !plain(pa)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && sameInput((a as any)[k], (b as any)[k]));
};
export { flush };
export type Acc = () => unknown;
export type Writer = { set: (v: unknown) => void; path: (keys: unknown[], v: unknown) => void; guess: (v: unknown, keys?: unknown[]) => void };
export type Entry = { get?: Acc; w?: Writer; value?: unknown };

// ---------------------------------------------------------------- values
export const ERR = { toString: () => "#error" }; export const PENDING_MARK = { toString: () => "#pending" };
export const fmt = (v: unknown): string => v === ERR ? "#error" : v === PENDING_MARK ? "#pending" : v === undefined ? "undefined" : typeof v === "string" ? v : JSON.stringify(v);
/** ST-2d / #129: `==` through a store compares proxies, which are stable across edits (solidjs/solid#5512). */
const same = (a: unknown, b: unknown): boolean => a === b;
/** A view: a node, a function (a hole, a control-flow accessor), or an array of views — which compiled JSX mixes with its
 *  static strings. An array of strings alone is a value. */
const isNode = (v: unknown): boolean => typeof v === "function" || (typeof v === "object" && v !== null && "kind" in (v as object) && ("tag" in (v as object) || "text" in (v as object)));
const isView = (v: unknown): boolean => isNode(v) || (Array.isArray(v) && (v.length === 0 || (v.every(x => x == null || typeof x === "string" || isView(x)) && v.some(x => x != null && typeof x !== "string"))));

// ---------------------------------------------------------------- failures (R-f; a copy of ref/src/failure.ts — this file is served alone)
type ErrorClass = ((...args: unknown[]) => Error) & { cls: new (...args: unknown[]) => Error; errorClass: string };
function errorClass(name: string, params: string[], message: (...args: unknown[]) => unknown): ErrorClass {
  const C = class extends Error { constructor(...args: unknown[]) { super(""); this.name = name; params.forEach((p, i) => { (this as unknown as Record<string, unknown>)[p] = args[i]; }); this.message = String(untrack(() => message(...args))); } };
  Object.defineProperty(C, "name", { value: name }); Object.defineProperty(C, "declared", { value: true });
  const f = ((...args: unknown[]) => new C(...args)) as ErrorClass; f.cls = C; f.errorClass = name; return f;
}
const PANIC = { panic: true } as const;   // R-f-10: statically discharges nothing; at run time takes whatever reaches it
const isA = (err: unknown, classes: unknown[] | undefined): boolean => !classes || classes.includes(PANIC) || classes.some(c => { const k = (c as { cls?: unknown })?.cls ?? c; return typeof k === "function" && err instanceof (k as new () => unknown); });
/** `e catch (x: C) => alt`, reactive: an error boundary around the read whose fallback is the value (Solid: an errored read
 *  reaches the nearest boundary even inside a JS `try`). The fallback is decided when read, so a change of class re-decides it. */
function catchAcc(f: () => unknown, match: (err: unknown) => boolean, alt: (err: unknown) => unknown): () => unknown {
  const acc = untrack(() => createErrorBoundary(() => readWhole(f()), (err: () => unknown) => new Fallback(() => { const e0 = err(); return match(e0) ? alt(e0) : new Forward(e0); })));
  return () => unwrapFallback(acc());
}
/** Imperative scope: an ordinary try. */
function tryCatch(f: () => unknown, match: (err: unknown) => boolean, alt: (err: unknown) => unknown): unknown {
  try { return f(); } catch (err) { if (err instanceof NotReadyError || !match(err)) throw err; return alt(err); }
}
/** `e catch (x: C) => alt` read where it was written. In reactive scope it is `catchAcc`'s boundary. Read with no observer —
 *  a component `fn` called from a handler — it is a snapshot (04 R-8): the committed value, or `alt` on a matching failure
 *  (R-f-7), as `tryCatch`; a fresh boundary there would have no committed value while a question is out (S-catch-snapshot). */
function catchRead(f: () => unknown, match: (err: unknown) => boolean, alt: (err: unknown) => unknown): unknown {
  return getObserver() ? catchAcc(f, match, alt)() : tryCatch(f, match, alt);
}
class Fallback { get: () => unknown; constructor(g: () => unknown) { this.get = g; } }
function unwrapFallback(v0: unknown): unknown { let v = v0; if (v instanceof Fallback) v = v.get(); if (v instanceof Forward) throw (v as Forward).err; return v; }
const NO_PROVISION: Entry = {};
class Forward { err: unknown; constructor(e: unknown) { this.err = e; } }

// ---------------------------------------------------------------- the wire (12 SF-6; a copy of ref/src/failure.ts's)
function wireCopy(v: unknown, where: string, fail: (msg: string) => never): unknown {
  if (v === null || v === undefined || typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (Array.isArray(v)) return v.map((x, i) => wireCopy(x, `${where}[${i}]`, fail));
  if (typeof v === "object") { const proto = Object.getPrototypeOf(v); if (proto === Object.prototype || proto === null) { const o: Record<string, unknown> = {}; for (const k of Object.keys(v as object)) o[k] = wireCopy((v as Record<string, unknown>)[k], `${where}.${k}`, fail); return o; } }
  return fail(`${where} is ${typeof v === "function" ? "a function" : `an instance of ${(v as object).constructor?.name ?? "a class"}`}, which the wire cannot carry: send data`);
}
const wireFailure = (err: unknown): unknown => err instanceof Error && (err.constructor as { declared?: boolean }).declared ? err : new Error("Internal Server Error");

// ---------------------------------------------------------------- flights (the scenario harness's async)
/** A controllable flight: an async iterable (a stream — each resolve is a landing) that actions await through `first`. */
export class Flight {
  key: string; first: Promise<unknown>; private settleFirst!: (v: unknown) => void; private rejectFirst!: (e: unknown) => void;
  private queue: { v?: unknown; e?: unknown }[] = []; private waiters: ((x: { v?: unknown; e?: unknown }) => void)[] = []; private started = false;
  constructor(key: string) { this.key = key; this.first = new Promise((r, j) => { this.settleFirst = r; this.rejectFirst = j; }); this.first.catch(() => {}); }
  private push(x: { v?: unknown; e?: unknown }) { const w = this.waiters.shift(); if (w) w(x); else this.queue.push(x); }
  resolve(v: unknown) { if (!this.started) { this.started = true; this.settleFirst(v); } this.push({ v }); }
  reject(e: unknown) { if (!this.started) { this.started = true; this.rejectFirst(e); } this.push({ e }); }
  [Symbol.asyncIterator]() {
    const next = (): Promise<IteratorResult<unknown>> => new Promise((res, rej) => { const take = (x: { v?: unknown; e?: unknown }) => { if ("e" in x) rej(x.e); else res({ value: x.v, done: false }); }; const q = this.queue.shift(); if (q) take(q); else this.waiters.push(take); });
    return { next, return: async () => ({ value: undefined, done: true as const }) };
  }
}

// ---------------------------------------------------------------- the test renderer (compile/string-renderer.ts)
import { R, serialize } from "./string-renderer.ts";

/** RG-8: Solid's \`Portal\` over the test renderer — the same shape as \`@solidjs/web\`'s: its content a memo, placed at the end
 *  of the document (\`body\`) by a queued (\`schedule: true\`) render effect, so behind a fallback it waits for the reveal (D-19);
 *  owned where it is written (its context, its disposal). It renders nothing in place. */
export function makePortal<N>(R: { createElement: (t: string) => N; insertNode: (p: N, n: N) => void; insert: (p: N, v: unknown) => void }, body: N) {
  return (props: { children: unknown }) => {
    const content = createMemo(() => props.children as unknown);
    createRenderEffect(() => [content(), getOwner()] as const, ([c, owner]) => {
      const box = R.createElement("portal"); R.insertNode(body, box);
      const dispose = runWithOwner(owner, () => createRoot(d => { R.insert(box, () => c); return d; }));
      return () => { dispose!(); const kids = (body as unknown as { children: N[] }).children; const i = kids.indexOf(box); if (i >= 0) kids.splice(i, 1); };
    }, { schedule: true } as never);
    return undefined;
  };
}


// ---------------------------------------------------------------- one app instance
export function createApp(opts: { api?: Record<string, (...a: any[]) => unknown> } = {}) {
  const flights = new Map<string, Flight>();
  const lastKey = new Map<string, string>();
  const truthOf = new Map<Acc, Acc>();                                  // an optimistic signal-form source: its guess layer -> its question
  const registry = new Map<string, Entry[]>();
  const contexts = new Map<string, ReturnType<typeof createContext<Entry | undefined>>>();
  const storeAccs = new WeakSet<object>();
  const innerOf = new WeakMap<object, () => unknown>();            // AC-5: a `:=` record or list source's accessor (a signal holding a store) -> that store: `affects` pends its fields too
  const rootOf = new WeakMap<object, () => unknown>();             // ST-5: a boxed question store's accessor (`store.v`) -> its store, which `refresh`/`affects` take
  const modules = new Map<unknown, Record<string, unknown>>();
  // An equation's hoisted awaits, re-asked with it by `refresh`. They are emitted just before the equation and claimed
  // by its accessor when it registers, so a refresh reaches only its own instance's (never a disposed mount's).
  const hoistedBy = new Map<string, Acc[]>();
  const hoistedOf = new WeakMap<Acc, Acc[]>();
  const caughtOf = new WeakMap<Acc, Acc>();                            // an equation ending in `await … catch`: its boundary -> its memo (#133)
  const log: string[] = [];
  let currentEq: string | null = null; let serverSeq = 0;
  const jsErrors = new Map<string, unknown>();   // MO-8: one class per declared JS error, per app
  type Ctx = { name: string; ctx: ReturnType<typeof createContext<Entry | undefined>>; dflt: (() => unknown) | null; owner: ReturnType<typeof getOwner>; dv: Entry | null };
  const flight = (key: string) => { let f = flights.get(key); if (!f) { f = new Flight(key); flights.set(key, f); } if (currentEq) lastKey.set(currentEq, key); return f; };
  const named = <T extends (...a: any[]) => unknown>(name: string | null, fn: T): T => (name ? ((...a: unknown[]) => { const was = currentEq; currentEq = name; try { return fn(...a); } finally { currentEq = was; } }) as T : fn);

  let portalOf: ReturnType<typeof makePortal> | undefined;
  const app = {
    root: { kind: "el", tag: "root", children: [], props: {} } as any,
    body: { kind: "el", tag: "body", children: [], props: {} } as any,   // RG-8: where portals render
    log, flights, lastKey, asyncError: null as unknown,
    frame: () => { const b = serialize(app.body); return b.trim() ? `${serialize(app.root)} » ${b}` : serialize(app.root); },   // the page, then its portals (RG-8)
    get Portal() { return portalOf ??= makePortal(R as never, app.body); },
    /** RG-4e: \`<props.icon />\`, a component the caller passed, applied here (Solid's \`dynamicComponent\`). */
    Dyn: (p: { $c: () => unknown }) => R.createComponent(dynamicComponent(() => p.$c() as never) as never, omit(p, "$c" as never) as never),
    mount(view: () => unknown) { return R.render(view as never, app.root); },

    // the prelude: what `import pure { … } from "./prelude"` and the built-in names refer to
    B: {
      len: (x: unknown) => (Array.isArray(x) || typeof x === "string") ? x.length : (typeof x === "object" && x) ? Object.keys(x).length : 0,
      str: (x: unknown) => fmt(x),
      map: (xs: unknown[], f: (x: unknown, i: number) => unknown) => xs.map(f),
      filter: (xs: unknown[], f: (x: unknown) => unknown) => xs.filter(f),
      sum: (xs: number[]) => xs.reduce((a, b) => a + b, 0),
      every: (xs: unknown[], f: (x: unknown) => unknown) => xs.every(f),
      indexOf: (xs: unknown[], f: (x: unknown) => unknown) => xs.findIndex(f),
      fail: (msg: string) => { throw Object.assign(new Error(msg), { panic: true }); },   // R-f-3: a JS throw — a panic, not in the failure row
      fetch: (key: string) => opts.api?.fetch ? opts.api.fetch(key) : flight(String(key)),
      log: (...a: unknown[]) => { log.push(`log(${a.map(fmt).join(", ")})`); },
    } as Record<string, any>,
    /** `import pure { f } from "./api"`: every function is a flight keyed by its name and formatted arguments. */
    /** MO-8: a class `api.d.rx` declares as an error: the real module's, or (in the harness) a stand-in `C(message)`. */
    jsError: (name: string) => jsErrors.get(name) ?? (jsErrors.set(name, (opts.api?.[name] as unknown) ?? errorClass(name, ["message"], (m?: unknown) => m ?? name)), jsErrors.get(name)),
    api: (name: string) => opts.api ? (opts.api[name] ?? (() => { throw new Error(`./api has no ${name}`); })) : (...a: unknown[]) => flight(`${name}:${a.map(fmt).join(",")}`),
    /** MO-10: the scenario prelude's `./prims` — Solid primitives, as a library writes them (`ref/compile/prims-solid.ts`). */
    prim: (name: string) => primsSolid({ createSignal: createSignal as any, createMemo: createMemo as any })[name] ?? (() => { throw new Error(`./prims has no ${name}`); }),

    // ---- the scenario harness's view of names (handler rows reach any live binding by name) ----
    reg(name: string, e: Entry) { let l = registry.get(name); if (!l) registry.set(name, (l = [])); l.push(e); const h = hoistedBy.get(name); if (h && e.get) { hoistedOf.set(e.get, h); hoistedBy.delete(name); } },
    lookup(name: string): Entry { const l = registry.get(name); if (!l?.length) throw new Error(`unbound ${name}`); for (let i = l.length - 1; i >= 0; i--) if (l[i].w) return l[i]; return l[l.length - 1]; },
    dget(name: string, live = false) { const e = app.lookup(name); return e.get ? (live ? e.get() : app.snapshot(e.get)) : e.value; },   // live: inside a probe (R-12), the read itself
    dset(name: string, keys: unknown[], v: unknown, guess = false) { const w = app.lookup(name).w; if (!w) throw new Error(`W-1: write to non-source ${name}`); if (guess) w.guess(v, keys); else if (keys.length) w.path(keys, v); else w.set(v); },

    // ---- declarations ----
    /** `source x := e`: atomic → a signal; structured → a store behind a signal slot, so the root can be replaced (ST-1, ST-2a). */
    /** With a guess written to it (AC-3), the writable is the truth and an optimistic layer derives from it: plain writes
     *  go to the truth, guesses to the layer, and each guess ends when its action's hold commits, showing the truth then. */
    source(name: string, init: unknown, guessed = false): [Acc, Writer] {
      void name;
      if (typeof init === "object" && init !== null) {
        const [store, setStore] = createStore(init as any); const [get, set] = createSignal<unknown>(store);
        const w: Writer = {
          set: v => { if (typeof v === "function") { setStore(v as any); set(store); } else if (typeof v === "object" && v !== null) { setStore(() => v as any); set(store); } else set(v); },
          path: pathWrite(setStore),
          guess: () => { throw new Error("a guess on a := source that the compiler did not mark as guessed"); },
        };
        if (guessed) {                                                    // createOptimisticStore(() => truth) over createStore(v)
          const [view, setView] = (createOptimisticStore as any)(() => get(), Array.isArray(init) ? [] : {});
          const acc = () => view; storeAccs.add(acc);
          return [acc, { ...w, guess: guessInto(setView) }];
        }
        innerOf.set(get, () => store);
        return [get, w];
      }
      const [get, set] = createSignal(init);
      if (guessed) {                                                      // createOptimistic(() => truth()) over createSignal(v)
        const [view, setGuess] = createOptimistic(() => get());
        return [view as Acc, { set: set as (v: unknown) => void, path: () => { throw new Error("a path write to an atomic source"); }, guess: setGuess as any }];
      }
      return [get, { set: set as (v: unknown) => void, path: () => { throw new Error("a path write to an atomic source"); }, guess: () => { throw new Error("a guess on a := source that the compiler did not mark as guessed"); } }];
    },
    /** `source x = e` (ST-5): createSignal(fn); with a guess written to it, a createOptimistic layer over that truth (AC-3);
     *  written or probed by path, createStore(fn, { v: undefined }) whose derive lands the answer in `v`. */
    question(name: string, compute: (prev: unknown) => unknown, opts: { loadingValue?: unknown } | undefined, mode: { optimistic: boolean; structured: boolean; derived?: boolean; record?: boolean; plain?: boolean }, key?: string): [Acc, Writer] {
      const fn = named(name, compute);
      // ST-5: a structured question's store holds its answer one level down, `{ v }`: Solid fixes a store's root as a list or a
      // record when it is made, before the answer lands, and `v` can be either (or null). Path writes and guesses go to `d.v[…]`.
      const derive = (draft: any) => { const r = fn(draft.v); if (r instanceof Flight || r instanceof Promise) return (async () => landBox(draft, r instanceof Flight ? await r.first : await r, key))(); return landBox(draft, r, key); };
      const seed = () => ({ v: undefined });
      if (mode.optimistic && mode.structured && mode.plain && !mode.derived) {   // AC-3 with plain writes too: createOptimisticStore(() => truth) over createStore(fn) — writes go to the truth, guesses to the layer
        const [truth, setTruth] = (createStore as any)(derive, seed(), key ? { key } : undefined);
        const tacc = () => truth; storeAccs.add(tacc);
        const [view, setView] = (createOptimisticStore as any)(() => truth, seed(), key ? { key } : undefined);
        const get = () => view.v; rootOf.set(get, () => view); truthOf.set(get, tacc);   // AC-4: `refresh x` re-asks the truth
        return [get, { set: writeBox(setTruth, key), path: pathWrite(inBox(setTruth)), guess: guessBox(setView, key) }];
      }
      if (mode.optimistic && mode.structured) {                        // AC-3 path targets: createOptimisticStore(fn, seed) — the derive writes its draft; the setter guesses per key
        const [store, setStore] = (createOptimisticStore as any)(derive, seed(), key ? { key } : undefined);
        const get = () => store.v; rootOf.set(get, () => store);
        const plain = () => { throw new Error("a plain write to an equation"); };
        return [get, { set: plain, path: plain, guess: guessBox(setStore, key) }];
      }
      if (mode.optimistic && mode.derived) {                             // AC-3 over an equation: createOptimistic(fn), whose setter only guesses
        const plain = () => { throw new Error("a plain write to an equation"); };
        const [get, setGuess] = createOptimistic(fn as any, opts as any);
        return [get as Acc, { set: plain, path: plain, guess: setGuess as any }];
      }
      if (mode.optimistic) {
        const [truth, setTruth] = createSignal(fn as any, opts as any);
        const [get, setGuess] = createOptimistic(() => truth());
        truthOf.set(get as Acc, truth as Acc);                            // AC-4: `refresh x` re-asks the truth, not the guess layer over it
        return [get, { set: setTruth as any, path: () => { throw new Error("optimistic path writes are not lowered yet"); }, guess: setGuess as any }];
      }
      if (mode.structured) {
        const [store, setStore] = (createStore as any)(derive, seed(), key ? { key } : undefined);
        const get = () => store.v; rootOf.set(get, () => store);
        return [get, { set: writeBox(setStore, key), path: pathWrite(inBox(setStore)), guess: () => { throw new Error("optimistic over a structured question source is not lowered yet"); } }];
      }
      const [get, set] = createSignal(fn as any, opts as any);
      return [get, { set: set as any, path: () => { throw new Error("a path write to an atomic source"); }, guess: () => { throw new Error("GUESS_NO_QUESTION"); } }];
    },
    memo: (name: string | null, fn: (prev: unknown) => unknown, opts?: { loadingValue?: unknown }): Acc => createMemo(named(name, fn) as any, opts as any) as Acc,
    deferred: (name: string, fn: (prev: unknown) => unknown, opts?: { loadingValue?: unknown }): Acc => createDeferred(named(name, fn) as any, opts as any) as Acc,
    /** `x key k = e` (ST-4): a keyed projection. */
    keyed: (name: string, key: string, fn: () => unknown, record = false): Acc => { const src = createMemo(named(name, () => fn()) as any); const p = createProjection(() => (src as Acc)() as any, (record ? {} : []) as any, { key } as any); const acc = () => p; storeAccs.add(acc); truthOf.set(acc, src as Acc); return acc; },   // AC-4: `refresh rows` re-asks the memo under the projection   // the answer is a memo (sync, or the tail await's); the projection reconciles it by key
    /** `x = draft(pre x -> seed) { … }` (ST-3). */
    draft: (seed: unknown, body: (d: any) => void): Acc => { const p = createProjection(body as any, seed as any); const acc = () => p; storeAccs.add(acc); return acc; },   // `affects x` takes the projection, not this wrapper
    /** `pre y` of another node (C-2): a companion memo carrying (current, previous), owned where `y` is declared. */
    pre: (get: Acc): Acc => { const m = createMemo((st: any) => ({ cur: get(), prev: st ? st.cur : undefined })); return () => (m() as { prev: unknown }).prev; },
    firstPaint: (f: () => unknown) => ({ loadingValue: untrack(f) }),
    /** `effect (…) { … }`: compute, then apply; fires on a differing value (EF-2); an input that failed doesn't fire it (EF-2a: the failure shows where it's read), and the next answer does; a store enters whole, as a snapshot. */
    effect(n: number, inputs: () => unknown[], apply: (p: unknown[]) => unknown) {
      const run = (vals: unknown[]) => { const r = apply(vals); return typeof r === "function" ? (r as () => void) : undefined; };
      let failed = false;
      const vals = createMemo((() => inputs().map(latestWhole)) as any, { equals: (a: unknown[], b: unknown[]) => !failed && a.length === b.length && a.every((v, i) => sameInput(v, b[i])) } as any) as () => unknown[];
      createEffect(vals as any, { effect: (v: unknown[]) => { failed = false; return run(v); }, error: () => { failed = true; } } as any);
    },
    /** `action f(…) { … }` (AC-1): a generator; a statement-level `await` is a hold-safe yield. */
    action(gen: (...a: unknown[]) => Generator<unknown, unknown, unknown>) {
      const run = action(gen as any) as (...a: unknown[]) => Promise<unknown>;
      return (...a: unknown[]) => { const p = run(...a); p.catch(e => { app.asyncError = e; }); return p; };
    },
    awaited: (v: unknown) => v instanceof Flight ? v.first : v,
    /** AC-1i (#126): the answers an action body holds; an unconsumed rejection is reported when the body ends. */
    holds: () => holds(v => v instanceof Flight ? v.first : v, e => { log.push(reportLine(fmt, e)); }),
    /** `x = await f() catch (e: C) => alt` (R-f-4): a matching rejection lands `alt` as the answer; others reject on. */
    settle: (p: unknown, match: (err: unknown) => boolean, alt: (err: unknown) => unknown) => p && typeof (p as Promise<unknown>).then === "function" ? (p as Promise<unknown>).then(v => v, err => { if (match(err)) return alt(err); throw err; }) : p,
    /** CSS-2: a dynamic class with the view's scope class after it. */
    scopedClass: (v: unknown, hash: string) => v == null || v === false || v === "" ? hash : `${v} ${hash}`,
    /** SV-7b: a client question — not asked on the server; the browser asks it once hydrated (Solid's \`ssrSource: "client"\`). */
    clientQuestion: (o?: { loadingValue?: unknown }) => ({ ...(o ?? {}), ssrSource: "client" }),
    /** 12 SF-2: a server fn as the client calls it — every call a flight. Asked in reactive scope it is a question, one
     *  flight per arguments, as a JS import's; in imperative scope each call is a new request. \`fn\` is the module-level
     *  \`"use server"\` function (SF-7a): the body in place, or — once Solid's \`transformDirectives\` has made it a reference
     *  — a request to the server. */
    serverRef(name: string, fn: (...a: unknown[]) => Promise<unknown>) {
      return (...args: unknown[]) => {
        const key = `${name}:${args.map(fmt).join(",")}`;
        const question = !!getObserver();
        if (question && flights.has(key)) return flights.get(key)!;
        const fl = question ? flight(key) : new Flight(`${key}#${serverSeq++}`);
        (globalThis as { __rx_app?: unknown }).__rx_app = app;   // the app a body run in place belongs to (it reads it once, at its start)
        let p: Promise<unknown>; try { p = Promise.resolve(fn(...args)); } catch (e) { p = Promise.reject(e); }
        p.then(v => fl.resolve(v), e => fl.reject(e));
        return fl;
      };
    },
    /** SF-6: a server fn's body (a generator, as an action's), driven by promises — not by an action: it is no change of
     *  the client's — behind a wire that copies arguments and result and lets only declared failures through. */
    serverCall(name: string, gen: (...a: unknown[]) => Generator<unknown, unknown, unknown>, args: unknown[]): Promise<unknown> {
      return new Promise((resolve, reject) => {
        const fail = (msg: string): never => { throw new Error(`WIRE_VALUE: ${name}: ${msg}`); };
        let g: Generator<unknown, unknown, unknown>;
        try { g = gen(...args.map((a, i) => wireCopy(a, `argument ${i + 1}`, fail))); } catch (e) { reject(e); return; }
        const step = (input: unknown, thrown: boolean) => {
          const was = currentEq; currentEq = null; let r: IteratorResult<unknown, unknown>;   // the body's flights are not the asking equation's
          try { r = untrack(() => thrown ? g.throw(input) : g.next(input)); } catch (e) { reject(wireFailure(e)); return; } finally { currentEq = was; }
          if (r.done) { try { resolve(wireCopy(r.value, "its result", fail)); } catch (e) { reject(e); } return; }
          Promise.resolve(r.value).then(v => step(v, false), e => step(e, true));
        };
        step(undefined, false);
      });
    },
    hoistedOf(get: Acc, hs: Acc[]) { hoistedOf.set(get, hs); },   // an app build's form of `hoisted` + `reg` (CP-4c, #80)
    hoisted(name: string, get: Acc) { let l = hoistedBy.get(name); if (!l) hoistedBy.set(name, (l = [])); l.push(get); },
    resolve: (get: Acc) => resolve(() => latestWhole(get())),              // AC-1: a store is pending only where it is read, and the action's later reads see the committed one, so its settled value is handed out as a copy (as `latest` does)
    until: (p: () => unknown) => until(p),                                   // AC-6
    onSettled: (f: () => void) => onSettled(f),                             // EF-7
    onFlush: (f: () => void) => onFlush(f),                                 // EF-8
    refresh(name: string, get: Acc) { const key = lastKey.get(name); if (key) flights.delete(key); for (const h of hoistedOf.get(get) ?? []) refresh(h as any); const t = truthOf.get(get) ?? caughtOf.get(get) ?? get; refresh((rootOf.get(t)?.() ?? (storeAccs.has(t) ? t() : t)) as any); },
    affects: (get0: Acc) => { const get = caughtOf.get(get0) ?? get0; affects((rootOf.get(get)?.() ?? (storeAccs.has(get) ? get() : get)) as any); const inner = innerOf.get(get); if (inner) affects(inner() as any); },   // a structured source's accessor wraps its store: Solid takes the store (#50), as `refresh` above
    preOr: (v: unknown, init: () => unknown) => v === undefined ? init() : v,

    // ---- modules (09 MO-1): a dependency's factory runs once per app; its exports are shared by every importer ----
    module(key: unknown, factory: (rt: unknown) => Record<string, unknown>) { let m = modules.get(key); if (!m) { m = factory(app); modules.set(key, m); } return m; },
    // ---- context (RG-7) ----
    owner: () => getOwner(),
    /** `context x: T = d` (RG-7): the declaration is the identity; `d`, if any, is evaluated once, owned where it is declared. */
    /** `context x: T = d` (RG-7): the declaration is the identity (a sentinel default: absence is ours to decide); `d` is
     *  evaluated once, owned where it is declared — created now, so it takes its id there on both sides (SV-3). */
    context(name: string, dflt: (() => unknown) | null): Ctx { return { name, ctx: createContext<Entry | undefined>(NO_PROVISION, name), dflt, owner: getOwner(), dv: dflt ? { get: createMemo(dflt as any) as Acc } : null }; },
    own: <T>(f: () => T): T => f(),                                        // RG-7b: the server's (rt-server.ts)
    provide(c: Ctx, e: Entry) { setContext(c.ctx, e); },
    use(c: Ctx, owner: ReturnType<typeof getOwner>): Entry {
      const e = getContext(c.ctx, owner ?? undefined); if (e && e !== NO_PROVISION) return e;
      if (c.dv) return c.dv;
      throw new Error(`RG-7b: no provision for ${c.name}`);
    },
    useGet(c: Ctx, owner: ReturnType<typeof getOwner>) { const e = app.use(c, owner); return e.get ? e.get() : e.value; },
    runWithOwner,

    // ---- reads ----
    /** An imperative read sees σ (H-10): a pending value is a value; a snapshot of an error throws it (R-f-7). */
    snapshot(get: Acc) { try { return untrack(get); } catch (e) { if (e instanceof NotReadyError) return PENDING_MARK; throw e; } },
    // ---- failures (R-f) ----
    errorClass, isA, PANIC, tryCatch, catchRead,
    /** R-f-4 over a tail await: the boundary over the equation's memo. `truth`, the memo, is what `refresh x` re-asks and
     *  `affects x` marks (AC-4, AC-5): the boundary's accessor is a plain closure, which Solid's `refresh` refuses (#133). */
    catchMemo(f: () => unknown, match: (err: unknown) => boolean, alt: (err: unknown) => unknown, truth?: Acc): Acc { const acc = catchAcc(f, match, alt) as Acc; if (truth) caughtOf.set(acc, truth); return acc; },
    throw: (e: unknown): never => { throw e; },
    /** `x == null` reads x: a store is the same object before its answer, so it is read here to wait for it (S-store-11). */
    eq: (a: unknown, b: unknown) => { if (getObserver()) { if (a == null) readWhole(b); else if (b == null) readWhole(a); } return same(a, b); },
    /** ST-5: a store tested whole (`!rows`, `rows ? … : …`, `rows && …`, `if rows`) reads it (S-store-12). Not in a handler. */
    cond: <T>(v: T): T => { if (getObserver() && isStore(v)) readWhole(v); return v; },
    untrack, omit, latest: (f: () => unknown) => latest(() => latestWhole(f())), isPending: (f: () => unknown) => isPending(() => readWhole(f())),
    fmt,

    // ---- views: compiled JSX (compile/jsx.ts) calls the renderer; these are the two helpers it calls on __rt ----
    /** `{e}`: a view is inserted as it is; any other value is formatted (the frame's text). */
    show: (v: unknown) => isView(v) ? v : fmt(v),
    /** `errored fallback(e: A | B)`: a failure of another class passes to the boundary above (R-f-4) — the fallback hands it out
     *  and a memo throws it there (a rethrow from the fallback itself did not recover until solidjs/solid#4277: ref/oracle/repros/dv7-rethrow.mjs). */
    TypedErrored(props: { classes: unknown[]; fallback: (err: Acc) => unknown; children: unknown }) {
      const classes = props.classes;
      const out = R.createComponent(Errored as any, {
        fallback: (err: Acc) => {
          const owner = getOwner(); const ok = createMemo(() => isA(err(), classes)); let shown: unknown = null;
          return new Fallback(() => ok() ? (shown ??= runWithOwner(owner, () => props.fallback(err))) : new Forward(err()));
        },
        get children() { return props.children; },
      });
      return createMemo(() => unwrapFallback(typeof out === "function" ? (out as Acc)() : out));
    },
  };
  return app;
}
export type App = ReturnType<typeof createApp>;

/** A path write `x.a.b := v` as a store setter's mutation. A function is applied to the path's value as Solid's setter
 *  form: it may change the draft in place, and returns the new value or nothing (W-6). */
/** W-7: a key lowered as a function of the draft (it reads the written source) is found on the draft, at the write. */
const atWrite = (keys: unknown[], d: unknown): (string | number)[] => keys.map(k => typeof k === "function" ? k(d) : k) as (string | number)[];
const pathWrite = (setStore: (f: (d: any) => unknown) => void) => (keys0: unknown[], v: unknown) => setStore((d: any) => { const keys = atWrite(keys0, d); let o = d; for (const k of keys.slice(0, -1)) o = o[k]; const last = keys[keys.length - 1]; if (typeof v !== "function") o[last] = v; else { const r = (v as (x: unknown) => unknown)(o[last]); if (r !== undefined) o[last] = r; } });   // W-6: a function is applied to the path's value
/** A guess through an optimistic store's setter: per key, or whole — a whole guess is the setter's return, which Solid
 *  diffs shallowly against the view as guesses. */
const guessInto = (setStore: (f: (d: any) => unknown) => void) => (v: unknown, keys0: unknown[] = []) => setStore((d: any) => { const keys = atWrite(keys0, d); if (keys.length === 0) return typeof v === "function" ? (v as (x: unknown) => unknown)(d) : v; let o = d; for (const k of keys.slice(0, -1)) o = o[k]; const last = keys[keys.length - 1]; if (typeof v !== "function") o[last] = v; else { const r = (v as (x: unknown) => unknown)(o[last]); if (r !== undefined) o[last] = r; } });

/** ST-5: a setter on a boxed store (`{ v }`) as a setter on its answer: a function's draft is `d.v`, and what it returns replaces it. */
const inBox = (setStore: (f: (d: any) => unknown) => void) => (f: (d: any) => unknown) => setStore((d: any) => { const r = f(d.v); if (r !== undefined) d.v = r; });
/** ST-5: an answer lands in a boxed store (`{ v }`). A keyed answer over a value of the same shape is returned as `{ v }`, and
 *  Solid reconciles it by key at any depth (ST-4a): a row whose key is still there keeps its object and takes the new leaves,
 *  so an equal answer changes nothing (#51, #64). Any other answer replaces `v`, so a list can follow null or a record. */
function landBox(draft: any, v: unknown, key: string | undefined): unknown {
  const cur = draft.v;
  if (key && v && typeof v === "object" && cur && typeof cur === "object" && Array.isArray(cur) === Array.isArray(v)) return { v };
  draft.v = v;
  return undefined;
}

/** ST-5a: two values that can land one inside the other: both lists, or both records. */
const sameShape = (a: unknown, b: unknown): boolean => !!a && !!b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b);
/** An unkeyed value landed inside the one already there: slot by slot for a list (rows replaced, not matched), field by
 *  field for a record; slots and fields it lacks are removed. */
function landInto(cur: any, v: any): void {
  if (Array.isArray(cur)) { for (let i = 0; i < v.length; i++) if (cur[i] !== v[i]) cur[i] = v[i]; if (cur.length !== v.length) cur.length = v.length; return; }
  for (const k of Object.keys(cur)) if (!(k in v)) delete cur[k];
  for (const k of Object.keys(v)) if (cur[k] !== v[k]) cur[k] = v[k];
}
/** ST-5, ST-4a: a guess on a boxed store. A whole-value guess on a keyed store lands as a write does (`writeBox`), so it
 *  reconciles by key and a row whose key stays keeps its object (a row region over it lives on); assigning `d.v` would
 *  replace every row. Path guesses and unkeyed whole guesses go to `d.v` as before. */
const guessBox = (setStore: (f: (d: any) => unknown) => void, key: string | undefined) => (v: unknown, keys: (string | number)[] = []) =>
  key && keys.length === 0 ? writeBox(setStore, key)(v) : guessInto(inBox(setStore))(v, keys);
/** ST-5a: a whole write `x := v` (or `x := f`) to a boxed source. A value of the same shape lands inside `v` — by key when
 *  the source is keyed, slot by slot otherwise — and only a value of another shape replaces `v`. Solid 2.0.6 loops when
 *  `v` is replaced under an optimistic layer that a `pending?` reads (fixed on Solid main by #5583); landing inside `v`
 *  is also how Solid's own setter treats a returned list. A function may change its draft in place and return nothing. */
const writeBox = (setStore: (f: (d: any) => unknown) => void, key: string | undefined) => (w: unknown) => setStore((d: any) => {
  if (typeof w === "function") { const r = (w as (x: unknown) => unknown)(d.v); if (r === undefined) return; w = r; }
  if (w === d.v) return;
  if (!sameShape(d.v, w)) { d.v = w; return; }
  if (key) { reconcile(w, key)(d.v); return; }
  landInto(d.v, w);
});
