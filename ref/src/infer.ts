// 06 AC-1b…AC-1e: what the compiler reads off an imperative body. Which arrows are actions without the keyword (AC-1b), and
// the checks every imperative run gets: a plain write an action holds across an `await` (HELD_WRITE, AC-1c), a read of a
// source the same change already wrote (STALE_OWN_READ, AC-1d), and a write after an `await` computed from the same source
// as read before it (STALE_WRITE_BACK, AC-1e), and a write into an answer after an `await` of anything but the server's (STALE_CAPTURE, AC-1g). Solid sees none of them: a TypeScript body's promises and reads are not
// visible to it, which is why it asks for `action(function* …)` and lets a stale read or a lost update through.
import type { Expr, Stmt } from "./ast.ts";
import { freeNames } from "./check.ts";

export type Trigger = "optimistic" | "affects" | "write+await";
type Fn = Extract<Expr, { k: "fn" }>;
type Closures = Map<string, Fn>;

/** AC-1: a run suspends only at a statement-level `await` (`await e`, `let v = await e`, either with a `catch`). */
export const stmtAwait = (s: Stmt): boolean => (s.k === "let" || s.k === "expr") && (s.e.k === "await" || (s.e.k === "catch" && s.e.e.k === "await"));

/** The local closures a body's own statements call by name: `let f = () => { … }`, statement-bodied, not an action of its own. */
const closureOf = (s: Stmt): Fn | null => s.k === "let" && s.e.k === "fn" && s.e.stmts && !inferredAction(s.e.stmts) ? s.e : null;
const calledClosure = (e: Expr, cl: Closures): Fn | null => e.k === "call" && e.f.k === "id" && cl.has(e.f.name) ? cl.get(e.f.name)! : null;

/** AC-1b: why an arrow's body is an action — it guesses, declares `affects`, or both writes a source and awaits — or null for
 *  a plain run. Its own statements only: not the bodies of closures in it (each is inferred on its own), not an inline
 *  `action { … }` (its own run), but through the local closures it calls (a call runs the closure's writes in this run). */
export function inferredAction(stmts: Stmt[]): Trigger | null {
  let guess: Trigger | null = null, write = false, wait = false;
  const seen = new Set<Fn>();
  const go = (ss: Stmt[], cl: Closures): void => {
    const local = new Map(cl);
    for (const s of ss) {
      const c = closureOf(s); if (c) local.set((s as { name: string }).name, c); else if (s.k === "let") local.delete(s.name);
      const called = (s.k === "expr" || s.k === "let") ? calledClosure(s.e, local) : null;
      if (called && !seen.has(called)) { seen.add(called); go(called.stmts!, local); }
      switch (s.k) {
        case "optimistic": guess ??= "optimistic"; break;
        case "affects": guess ??= "affects"; break;
        case "write": write = true; break;
        case "let": case "expr": if (stmtAwait(s)) wait = true; break;
        case "sif": go(s.t, local); go(s.f, local); break;
        case "try": go(s.body, local); if (s.handler) go(s.handler, local); if (s.fin) go(s.fin, local); break;
      }
    }
  };
  go(stmts, new Map());
  return guess ?? (write && wait ? "write+await" : null);
}
/** AC-1h: whether an action's change can outlast its call — its body (not a closure's) awaits, re-asks, or declares `affects`. */
export const actionWaits = (ss: Stmt[]): boolean => ss.some(s => stmtAwait(s) || s.k === "refresh" || s.k === "affects" || (s.k === "sif" && (actionWaits(s.t) || actionWaits(s.f))) || (s.k === "try" && (actionWaits(s.body) || actionWaits(s.handler ?? []) || actionWaits(s.fin ?? []))));
export const triggerText = (t: Trigger): string => t === "write+await" ? "it writes and awaits" : `it has \`${t === "optimistic" ? "guess" : t}\``;

export type Finding = { code: "HELD_WRITE" | "STALE_OWN_READ" | "STALE_WRITE_BACK" | "STALE_CAPTURE" | "STALE_NEXT_READ" | "STALE_INDEX"; name: string; via?: string; call?: string };
/** An action a run calls by name (#116): its parameters, body, and how names in that body resolve to actions. */
export type Callee = { params: string[]; body: Stmt[]; callee?: (name: string) => Callee | undefined };
/** A parameter type that names a plain value (an id, a title, a position), not a row: `number`, `string`, `boolean`, literals, `null`. */
export const scalarType = (t?: string): boolean => !!t && t.split("|").every(m => /^\s*(number|string|boolean|null|undefined|"[^"]*"|'[^']*'|-?\d+(\.\d+)?)\s*$/.test(m));
export type RunOpts = { ptypes?: (string | undefined)[]; answered?: (name: string) => boolean; stateful?: (name: string) => boolean; isAction?: (name: string) => boolean; callee?: (name: string) => Callee | undefined; reaches?: (fn: string, source: string) => boolean };   // reaches: AC-1k, a fn named in the run's scope reads the source, through the fns it calls
type Path = string[];                                                   // keys from the source; "*" a computed key
type Dep = { k: string; path: Path; epoch: number; caller?: boolean };   // caller: reached a called action through its argument (#116)                    // AC-1e: a source read, and the awaits passed when it was read
// taint: the source reads each local's value was computed from; epoch: the awaits passed on this path (the most, after a merge)
type State = { written: Map<string, Path[]>; held: Set<string>; dead: boolean; taint: Map<string, Dep[]>; epoch: number };
const clone = (s: State): State => ({ written: new Map([...s.written].map(([k, v]) => [k, [...v]])), held: new Set(s.held), dead: s.dead, taint: new Map([...s.taint].map(([k, v]) => [k, [...v]])), epoch: s.epoch });
const merge = (...ss: State[]): State => {
  const live = ss.filter(s => !s.dead); if (!live.length) return { ...clone(ss[0]), dead: true };
  const out: State = { written: new Map(), held: new Set(), dead: false, taint: new Map(), epoch: 0 };
  for (const s of live) {
    for (const [k, v] of s.written) out.written.set(k, [...(out.written.get(k) ?? []), ...v]); s.held.forEach(h => out.held.add(h));
    for (const [k, v] of s.taint) out.taint.set(k, [...(out.taint.get(k) ?? []), ...v]); out.epoch = Math.max(out.epoch, s.epoch);
  }
  return out;
};
const overlaps = (a: Path, b: Path): boolean => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i] && a[i] !== "*" && b[i] !== "*") return false; return true; };

/** AC-1c…AC-1e and AC-1g over one imperative run. `action`: the body is one change across its awaits (AC-1); a plain run's change
 *  ends at each `await` (07 §5). `inferred`: an action by AC-1b, the only kind HELD_WRITE applies to — a declared `action`
 *  holds an early write on purpose (a transition: `action go() { id := 2; await prefetch() }`, S-solid-20). `bound`: the
 *  run's parameters. In source order, per path: a plain write that reaches an `await` in an inferred action is HELD_WRITE;
 *  a read of a source this change wrote, at an overlapping key, is STALE_OWN_READ; a plain write after an `await` whose value comes from a read of the same source (at an overlapping key) taken before that `await`, directly or through a local, is STALE_WRITE_BACK.
 *  In a declared action (`opts`), a write after an `await` into a source with a question (an answer) whose value — closures
 *  included — names a source or equation, a local read from one, or a parameter typed as a row (not a plain value), is
 *  STALE_CAPTURE (AC-1g): it takes only the `await`'s value, plain arguments, and its own value at the write. A guess is not a held write (it shows now, H-11) but is a write a read does not see (H-10). A
 *  functional write (`x := v => …`, W-6) reads nothing now; a closure's body runs later, unless it is a local closure called
 *  here; `pending?` and `latest` are probes, not snapshots — but `latest x` after this change wrote `x` misses that write
 *  as a plain read does (AC-1h: it shows the writes other changes hold), so it is STALE_OWN_READ too (#112). Each
 *  finding once per name. */
export function runFindings(stmts: Stmt[], action: boolean, bound: string[] = [], inferred = false, opts: RunOpts = {}): Finding[] {
  const out: Finding[] = []; const said = new Set<string>();
  const report = (code: Finding["code"], name: string, via?: string, call?: string) => { const k = code + name; if (!said.has(k)) { said.add(k); out.push({ code, name, ...(via ? { via } : {}), ...(call ? { call } : {}) }); } };
  const key = (name: string, ctx?: boolean) => (ctx ? "use " : "") + name;
  // AC-1h: plain writes computed from their own source, in a change that is held — a declared action's body before an
  // `await`, or a plain run's stretch that calls an action by name (it joins that action's change, AC-1). An inferred
  // action's are HELD_WRITE already.
  let next: string[] = []; let joins: string | null = null; let seen = new Set<string>(); const localActions = new Set<string>();   // seen: sources this change read plainly (a functional write beside one still leaves that read stale)
  const flushNext = (held: boolean) => { if (held && !inferred) next.forEach(n => report("STALE_NEXT_READ", n, joins ?? undefined, nextCall.get(n))); next = []; nextCall.clear(); joins = null; seen = new Set(); };
  // #116: an action this run calls by name runs in the same change (AC-1), so its body is walked here too, with what the
  // run wrote so far as `entry`: a read there of a source the run wrote is STALE_OWN_READ, and a write there computed from
  // an argument the run computed from the same source joins AC-1h. The called body's own findings are its own (checked
  // where it is declared); its writes and awaits do not change the run's state.
  let entry: Map<string, Path[]> | null = null; let inCall: string | null = null; let calleeOf = opts.callee; const visiting = new Set<Stmt[]>(); const nextCall = new Map<string, string>(); let calleeAwaited = false;
  const walk = (ss: Stmt[], st: State, shadow: Set<string>, cl: Closures, depth: Set<Fn>): State => {
    const sh = new Set(shadow); const local = new Map(cl);
    const read = (e: Expr): void => {
      const path: Path = []; let x = e;
      while (x.k === "member" || x.k === "index") { if (x.k === "member") path.unshift(x.p); else { path.unshift(x.i.k === "lit" && typeof x.i.v === "string" ? x.i.v : "*"); read(x.i); } x = x.o; }
      if ((x.k === "id" && !sh.has(x.name)) || x.k === "use") {
        const k = key(x.name, x.k === "use"); const ws = (entry ?? st.written).get(k);
        if (ws?.some(w => overlaps(w, path))) report("STALE_OWN_READ", k, undefined, inCall ?? undefined);
        seen.add(k);
        return;
      }
      if (x !== e) { read(x); return; }
      switch (x.k) {
        case "latest": {                                                // AC-1d (#112): `latest x` sees writes other changes hold, not this change's own
          const lp: Path = []; let y = x.e;
          while (y.k === "member" || y.k === "index") { if (y.k === "member") lp.unshift(y.p); else { lp.unshift(y.i.k === "lit" && typeof y.i.v === "string" ? y.i.v : "*"); read(y.i); } y = y.o; }
          if ((y.k === "id" && !sh.has(y.name)) || y.k === "use") { const k = key(y.name, y.k === "use"); if ((entry ?? st.written).get(k)?.some(w => overlaps(w, lp))) report("STALE_OWN_READ", k, "latest", inCall ?? undefined); }
          return;
        }
        case "fn": case "serverfn": case "draft": case "pending": case "lit": case "pre": case "peek": case "stylemap": return;
        case "call": {
          const c = calledClosure(x, local);
          if (!action && !entry && !c && x.f.k === "id" && !joins && ((!sh.has(x.f.name) && opts.isAction?.(x.f.name)) || localActions.has(x.f.name))) joins = x.f.name;
          x.args.forEach(read);
          if (c) { if (!depth.has(c)) { const inner = new Set(sh); c.params.forEach(p => inner.add(p)); const after = walk(c.stmts!, { ...clone(st), dead: false }, inner, local, new Set([...depth, c])); st.written = after.written; st.held = after.held; st.epoch = after.epoch; } return; }
          if (x.f.k === "id" && !sh.has(x.f.name)) { const a = calleeOf?.(x.f.name); if (a && !visiting.has(a.body)) callIn(a, x.f.name, x.args); }
          read(x.f); return;
        }
        default:
          for (const v of Object.values(x as object)) {
            if (Array.isArray(v)) v.forEach(y => { if (y && typeof y === "object") { if ("k" in y) read(y as Expr); else if ("v" in y) read((y as { v: Expr }).v); else if ("spread" in y) read((y as { spread: Expr }).spread); } });
            else if (v && typeof v === "object" && "k" in (v as object)) read(v as Expr);
          }
      }
    };
    // AC-1e: the source reads a value is computed from now — read directly (at this epoch) or through a local's taint. A
    // closure's body runs later; an awaited answer is the server's, not a snapshot of a source.
    const deps = (e: Expr, out: Dep[] = []): Dep[] => {
      const path: Path = []; let x = e;
      while (x.k === "member" || x.k === "index") { if (x.k === "member") path.unshift(x.p); else { path.unshift(x.i.k === "lit" && typeof x.i.v === "string" ? x.i.v : "*"); deps(x.i, out); } x = x.o; }
      if (x.k === "id" && sh.has(x.name)) { out.push(...(st.taint.get(x.name) ?? [])); return out; }
      if (x.k === "id" || x.k === "use") { out.push({ k: key(x.name, x.k === "use"), path, epoch: st.epoch }); return out; }
      if (x !== e) return deps(x, out);
      switch (x.k) {
        case "fn": case "serverfn": case "draft": case "pending": case "latest": case "lit": case "pre": case "peek": case "stylemap": case "await": return out;
        default:
          for (const v of Object.values(x as object)) {
            if (Array.isArray(v)) v.forEach(y => { if (y && typeof y === "object") { if ("k" in y) deps(y as Expr, out); else if ("v" in y) deps((y as { v: Expr }).v, out); else if ("spread" in y) deps((y as { spread: Expr }).spread, out); } });
            else if (v && typeof v === "object" && "k" in (v as object)) deps(v as Expr, out);
          }
          return out;
      }
    };
    // AC-1g: the locals and parameters a write's value names, closures included (a functional write's closure runs at the
    // write, but a local it names was fixed before it) — with each one's taint.
    const caps = (e: Expr): { via: string; d: Dep }[] => { const ns = new Set<string>(); freeNames(e, new Set(), ns); return [...ns].filter(n => sh.has(n)).flatMap(n => (st.taint.get(n) ?? []).map(d => ({ via: n, d }))); };
    const callIn = (a: Callee, name: string, args: Expr[]) => {
      const taint = new Map<string, Dep[]>(); a.params.forEach((p, i) => { if (args[i]) taint.set(p, deps(args[i]).map(d => ({ ...d, caller: true }))); });
      const saved = { entry, inCall, calleeOf, seen, calleeAwaited }; calleeAwaited = false;
      entry = entry ?? clone(st).written; inCall = inCall ?? name; calleeOf = a.callee; seen = new Set(); visiting.add(a.body);
      walk(a.body, { written: clone(st).written, held: new Set(), dead: false, taint, epoch: st.epoch }, new Set(a.params), new Map(), new Set());
      visiting.delete(a.body); ({ entry, inCall, calleeOf, seen, calleeAwaited } = saved);
    };
    const onAwait = () => { if (entry) { calleeAwaited = true; return; } if (action) { st.held.forEach(h => report("HELD_WRITE", h)); st.held.clear(); flushNext(true); } else { st.written.clear(); flushNext(!!joins); } };
    for (const s of ss) {
      if (st.dead) break;
      switch (s.k) {
        case "let": case "expr": {
          read(s.e);
          const d = stmtAwait(s) ? [] : deps(s.e);
          if (stmtAwait(s)) { if (!entry) st.epoch++; onAwait(); }
          if (s.k === "let") { const c = closureOf(s); sh.add(s.name); st.taint.set(s.name, d); if (c) local.set(s.name, c); else local.delete(s.name); if (s.e.k === "fn" && s.e.stmts && inferredAction(s.e.stmts)) localActions.add(s.name); else localActions.delete(s.name); }
          break;
        }
        case "write": case "optimistic": {
          const k = key(s.target.name, s.target.ctx);
          {                                                               // W-7: a key's read of the written source is found at the write, not on the run's snapshot
            const saved = new Set(sh); if (!s.target.ctx) sh.add(s.target.name);
            for (const p of s.target.path) if (typeof p !== "string") read(p);
            sh.clear(); saved.forEach(n => sh.add(n));
          }
          if (s.e.k !== "fn") read(s.e);
          const wpath = s.target.path.map(p => typeof p === "string" ? p : p.k === "lit" && typeof p.v === "string" ? p.v : "*");
          if (entry) {                                                    // #116: only a write from the run's own read, through an argument, before the called body's first `await`
            if (s.k === "write" && s.e.k !== "fn" && !calleeAwaited && deps(s.e).some(d => d.caller && d.k === k && overlaps(d.path, wpath))) { next.push(k); nextCall.set(k, inCall!); }
            st.written.set(k, [...(st.written.get(k) ?? []), wpath]); break;
          }
          if (s.k === "write" && st.epoch > 0) {                          // AC-1k: an index kept in a local, from a read of the written source, used after an `await`
            const ix = s.target.path.flatMap(p => typeof p === "string" ? [] : caps(p)).find(c => c.d.k === k);
            if (ix) report("STALE_INDEX", k, ix.via);
            else if (!s.target.ctx && opts.reaches) {                     // a fn the key calls reads the source: its read is a snapshot, not found at the write (W-7 moves only the key's own reads)
              const ns = new Set<string>(); for (const p of s.target.path) if (typeof p !== "string") freeNames(p, new Set(), ns);
              const f = [...ns].find(n => !sh.has(n) && opts.reaches!(n, s.target.name));
              if (f) report("STALE_INDEX", k, `${f}(…)`);
            }
          }
          const back = s.k === "write" && s.e.k !== "fn" && deps(s.e).some(d => d.k === k && d.epoch < st.epoch && overlaps(d.path, wpath));
          if (back) report("STALE_WRITE_BACK", k);
          else if (s.k === "write" && (s.e.k === "fn" ? seen.has(k) : deps(s.e).some(d => d.k === k && (action || d.epoch === st.epoch) && overlaps(d.path, wpath)))) next.push(k);
          else if (s.k === "write" && st.epoch > 0 && !s.target.ctx && opts.answered?.(s.target.name)) {
            // the answer takes the server's answer, plain arguments and its own value at the write (the closure's argument):
            // a row parameter, a local read from any source (before the `await` or after it), or another source read here is not the server's
            const c = caps(s.e)[0]?.via; const ns = new Set<string>(); freeNames(s.e, new Set(), ns);
            const o = c ?? [...ns].find(n => !sh.has(n) && !!opts.stateful?.(n));
            if (o) report("STALE_CAPTURE", k, o);
          }
          st.written.set(k, [...(st.written.get(k) ?? []), wpath]);
          if (s.k === "write" && inferred) st.held.add(k);
          break;
        }
        case "return": if (s.e) read(s.e); st.dead = true; break;
        case "throw": read(s.e); st.dead = true; break;
        case "sif": { read(s.c); const t = walk(s.t, clone(st), sh, local, depth), f = walk(s.f, clone(st), sh, local, depth); Object.assign(st, merge(t, f)); break; }
        case "try": {
          const before = clone(st);
          const body = walk(s.body, clone(st), sh, local, depth);
          const caught = s.handler ? walk(s.handler, merge(before, { ...body, dead: false }), s.catchName ? new Set([...sh, s.catchName]) : sh, local, depth) : null;
          const end = caught ? merge(body, caught) : body;
          if (s.fin) { const fin = walk(s.fin, merge(before, { ...end, dead: false }), sh, local, depth); Object.assign(st, fin, { dead: fin.dead || end.dead }); }
          else Object.assign(st, end);
          break;
        }
        case "action": case "refresh": case "affects": break;            // an inline action is its own run, checked on its own
      }
    }
    return st;
  };
  const taint0 = new Map<string, Dep[]>(); bound.forEach((p, i) => { const t = opts.ptypes?.[i]; if (t && !scalarType(t)) taint0.set(p, [{ k: "param " + p, path: [], epoch: 0 }]); });
  walk(stmts, { written: new Map(), held: new Set(), dead: false, taint: taint0, epoch: 0 }, new Set(bound), new Map(), new Set());
  flushNext(!action && !!joins);                                       // a declared action's writes after its last `await` land as it ends
  return out.filter(f => f.code !== "STALE_NEXT_READ" || !said.has("HELD_WRITE" + f.name));
}

