// R-1 / 07 §3 ("`await` may appear anywhere in an expression; the compiler lifts each one to its own flight"): the awaits of an
// equation that are not its result, each with the conditions under which the equation reaches it (E-11: an arm not selected is
// not demanded, so its flight is not asked). The oracle and the compiler hoist each into its own async node, asked only while
// its guards hold; the equation reads that node where the `await` was.
import type { Expr, Markup, Stmt } from "./ast.ts";

export type Guard = { e: Expr; neg?: boolean; nullish?: boolean };
export type Hoisted = { node: Extract<Expr, { k: "await" }>; guards: Guard[] };
export type HoistedCatch = { node: Extract<Expr, { k: "catch" }>; guards: Guard[] };

/** `tail = false`: every await of `root` — a reader of a view, an effect's input or a provision, whose expression is not an
 *  equation's own memo, so even its result-position `await` is a flight of its own (07 §3). */
export function nonTailAwaits(root: Expr, tail = true): Hoisted[] {
  const out: Hoisted[] = [];
  const walk = (x: Expr, tail: boolean, g: Guard[]): void => {
    switch (x.k) {
      case "await": if (!tail) out.push({ node: x, guards: g }); walk(x.e, false, g); if (x.init) walk(x.init, false, g); return;
      case "if": walk(x.c, false, g); walk(x.t, tail, [...g, { e: x.c }]); walk(x.f, tail, [...g, { e: x.c, neg: true }]); return;
      case "bin":
        walk(x.l, false, g);
        if (x.op === "&&") walk(x.r, false, [...g, { e: x.l }]);
        else if (x.op === "||") walk(x.r, false, [...g, { e: x.l, neg: true }]);
        else if (x.op === "??") walk(x.r, false, [...g, { e: x.l, nullish: true }]);
        else walk(x.r, false, g);
        return;
      case "catch": walk(x.e, tail, g); walk(x.alt, false, g); return;
      case "fn": case "draft": return;                                  // a closure's body runs later; a draft's statements are its own
      default:
        for (const v of Object.values(x as object)) {
          if (Array.isArray(v)) v.forEach(y => { if (y && typeof y === "object") { if ("k" in y) walk(y as Expr, false, g); else if ("v" in y) walk((y as { v: Expr }).v, false, g); else if ("spread" in y) walk((y as { spread: Expr }).spread, false, g); } });
          else if (v && typeof v === "object" && "k" in (v as object)) walk(v as Expr, false, g);
        }
    }
  };
  walk(root, tail, []);
  return out;
}

/** 07 §3: the expressions a region's own view reads — readers, attributes (not handlers), `if` conditions, `for` collections,
 *  `loading on(…)` and fallbacks, `portal to(…)` — but not its sub-regions', which are hoisted where they are set up. Their
 *  awaits are hoisted with `nonTailAwaits(e, false)`. An `errored` fallback binds its error, so it stays out. */
export function viewReaders(ms: Markup[]): Expr[] {
  return ms.flatMap((m): Expr[] => {
    switch (m.k) {
      case "read": return [m.e];
      case "el": return [...m.attrs.filter(a => !/^on[A-Z:]/.test(a.name)).map(a => a.e), ...viewReaders(m.children)];
      case "mif": return [m.c];
      case "mfor": return [m.xs];
      case "loading": return [...(m.on ? [m.on] : []), ...viewReaders(m.fallback)];
      case "portal": return m.to ? [m.to] : [];
      default: return [];
    }
  });
}

/** R-f-4 inside an equation: each `x catch alt` that is not the equation's result and holds no `await` — the compiler gives it
 *  one boundary of its own, made once beside the equation, not a new boundary on every run of the equation's memo. Its guards
 *  are the conditions under which the equation reaches it. Closures and drafts keep theirs. */
export function innerCatches(root: Expr): HoistedCatch[] {
  const out: HoistedCatch[] = [];
  const hasAwait = (x: unknown): boolean => { if (!x || typeof x !== "object") return false; if (Array.isArray(x)) return x.some(hasAwait); const o = x as Record<string, unknown>; if (o.k === "fn") return false; if (o.k === "await" || o.k === "pre") return true; return Object.values(o).some(hasAwait); };
  const walk = (x: Expr, root: boolean, g: Guard[]): void => {
    switch (x.k) {
      case "catch": if (root) { walk(x.e, false, g); walk(x.alt, false, g); } else if (!hasAwait(x)) out.push({ node: x, guards: g }); return;
      case "if": walk(x.c, false, g); walk(x.t, false, [...g, { e: x.c }]); walk(x.f, false, [...g, { e: x.c, neg: true }]); return;
      case "bin":
        walk(x.l, false, g);
        if (x.op === "&&") walk(x.r, false, [...g, { e: x.l }]);
        else if (x.op === "||") walk(x.r, false, [...g, { e: x.l, neg: true }]);
        else if (x.op === "??") walk(x.r, false, [...g, { e: x.l, nullish: true }]);
        else walk(x.r, false, g);
        return;
      case "fn": case "draft": case "await": case "pre": return;
      default:
        for (const v of Object.values(x as object)) {
          if (Array.isArray(v)) v.forEach(y => { if (y && typeof y === "object") { if ("k" in y) walk(y as Expr, false, g); else if ("v" in y) walk((y as { v: Expr }).v, false, g); else if ("spread" in y) walk((y as { spread: Expr }).spread, false, g); } });
          else if (v && typeof v === "object" && "k" in (v as object)) walk(v as Expr, false, g);
        }
    }
  };
  walk(root, true, []);
  return out;
}

/** AC-1i (#126): the answers an action holds — each `let b = e` (not itself awaited) of its body whose every use is a
 *  statement-level `await b` (with or without `catch`) of the same body, declared once. The action observes `b` as it binds
 *  it, so a rejection before its `await` is not a global unhandled rejection, and reports one nobody consumed when it exits.
 *  A binding used any other way (passed on, stored, read in a closure) is plain JavaScript and is not held. An inline
 *  `action { … }` is its own run, with its own answers. */
export function heldAnswers(body: Stmt[]): Set<string> {
  const decls = new Map<string, number>(); const cands = new Set<string>(); const awaits = new Map<string, number>(); const ids = new Map<string, number>();
  const awaitedId = (e: Expr): string | null => { const a = e.k === "catch" ? e.e : e; return a.k === "await" && a.e.k === "id" ? a.e.name : null; };
  const stmts = (ss: Stmt[]): void => {
    for (const s of ss) {
      if (s.k === "let" || s.k === "expr") {
        const n = awaitedId(s.e); if (n) awaits.set(n, (awaits.get(n) ?? 0) + 1);
        if (s.k === "let") { decls.set(s.name, (decls.get(s.name) ?? 0) + 1); const top = s.e.k === "catch" ? s.e.e : s.e; if (top.k !== "await") cands.add(s.name); }
      }
      else if (s.k === "sif") { stmts(s.t); stmts(s.f); }
      else if (s.k === "try") { stmts(s.body); if (s.handler) stmts(s.handler); if (s.fin) stmts(s.fin); }
    }
  };
  const count = (x: unknown): void => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) { x.forEach(count); return; }
    const o = x as Record<string, unknown>;
    if (o.k === "id" && typeof o.name === "string") ids.set(o.name, (ids.get(o.name) ?? 0) + 1);
    for (const v of Object.values(o)) count(v);
  };
  stmts(body); count(body);
  return new Set([...cands].filter(n => decls.get(n) === 1 && (awaits.get(n) ?? 0) > 0 && awaits.get(n) === ids.get(n)));
}
