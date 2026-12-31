# fuzz — the compiler against the interpreter

A differential fuzzer. It draws random `.rx` programs, runs each one through three runners in lockstep, and saves
every program on which they show different frames:

| runner | what it is |
| --- | --- |
| interp | `src/runtime.ts`, the spec's own semantics |
| oracle | `oracle/lower.ts`, the program interpreted onto Solid |
| compiled | the compiled module (`compile/emit.ts`, or the Rust crate with `RX_CRATE=1`) on Solid |

When two runners agree and the third doesn't, the odd one out is the first suspect. Solid is the base (Ryan,
2026-12-24): where compiled and oracle agree against the interpreter, either the interpreter and spec change or the
behaviour is raised in Solid.

## Programs

`gen.ts` draws a set of feature choices and prints them. Every program is one component over a list of
`{ id, t }` records: a question (`source items = await fetch("list")`), a client layer over one
(`server = await …; source items = server`), or a seeded source. Up to three actions (`rename`, `add`, `remove`,
`flip`) guess (a path or the whole list), write after their `await`, `refresh`, clear and set an error source with
a guess, `affects`, or guess a `busy` flag. The view has `errored`/`loading` regions, `pending?`, `latest`, rows, an
effect, and optionally a detail question `fetch(\`item ${sel}\`)` under `loading on(sel)`.

A trail is the steps after mount: a handler row (an action call with a fresh fetch key, or `sel := n`) or the
landing of one flight that is open in every runner (resolved with a list, a string or `0`, or rejected). A handler
calls an action only while the list is on screen, as a button inside its regions would (R-8, AC-3a).

## Running

```sh
cd ref
F="node --experimental-strip-types --conditions=browser --conditions=development"
npm run fuzz -- 1 400                   # seeds 1..400; mismatches go to fuzz/.found/seed-N.json
$F fuzz/shrink.ts fuzz/.found/seed-N.json   # writes fuzz/.found/seed-N.md: a small program, trail and frames
$F fuzz/try.ts prog.rx 'resolve "list" []' 'handler reload()'   # one program, every runner, side by side
```

`RX_CRATE=1` runs the compiled runner on the crate's lowering. The shrinker keeps a candidate only if the runners
split the same way at the first row where they disagree (e.g. `interp | oracle=compiled`), and no runner throws
unless one did in the original. It drops trail steps, rows of answers, then features (`simplifications` in
`gen.ts`), then single lines. Each replay runs in a worker with a time limit (`pool.ts`), so a program that never
settles costs a timeout; `--hang` shrinks such a program instead.
