# S-effect-equal-1 — an input that re-runs to an equal value neither cleans up nor fires

Rules exercised: EF-2, EF-2a, EF-3.

An effect fires when one of its inputs has a new value (EF-2). An input can re-run and produce the value it had (`n > 0`
stays `true` as `n` goes from 1 to 2): then nothing happens, not the cleanup either, so a cleanup always pairs with the
run before it. Solid's `createEffect` compares nothing and runs the last cleanup before each callback, so the comparison
sits in a memo over the inputs (#161). After a failed input the next value fires even when it equals the one before the
failure (EF-2a). When the effect's region ends, its cleanup runs once.

## Program

```rx
export default component App() {
  source n := 0
  effect (n > 0) { log("run"); return () => { log("clean") } }
  <p>{n}</p>
}
```

## Frames

| instant | action | frame | effect |
| --- | --- | --- | --- |
| 0 | mount | `0` | `log(run)` |
| 1 | handler `n := 1` | `1` | `log(clean); log(run)` |
| 2 | handler `n := 2` | `2` | — |
| 3 | handler `n := 0` | `0` | `log(clean); log(run)` |

## Variant: an equation as the input

```rx
export default component App() {
  source n := 0
  isOn = n > 0
  effect (isOn) { log("run"); return () => { log("clean") } }
  <p>{n}</p>
}
```

| instant | action | frame | effect |
| --- | --- | --- | --- |
| 0 | mount | `0` | `log(run)` |
| 1 | handler `n := 1` | `1` | `log(clean); log(run)` |
| 2 | handler `n := 2` | `2` | — |
| 3 | handler `n := 0` | `0` | `log(clean); log(run)` |

## Variant: two inputs, one changes

```rx
export default component App() {
  source n := 0
  effect (n > 0, n > 5) { log("run"); return () => { log("clean") } }
  <p>{n}</p>
}
```

| instant | action | frame | effect |
| --- | --- | --- | --- |
| 0 | mount | `0` | `log(run)` |
| 1 | handler `n := 1` | `1` | `log(clean); log(run)` |
| 2 | handler `n := 2` | `2` | — |
| 3 | handler `n := 6` | `6` | `log(clean); log(run)` |

## Variant: an equal answer after a failure fires (EF-2a)

```rx
export default component App() {
  source n := 0
  x = await fetch("q" + n) -> 0
  effect (x > 0) { log("run"); return () => { log("clean") } }
  errored fallback(e) { <p>err</p> } { <p>{x}</p> }
}
```

| instant | action | frame | effect |
| --- | --- | --- | --- |
| 0 | mount | `0` | `log(run)` |
| 1 | resolve "q0" 1 | `1` | `log(clean); log(run)` |
| 2 | handler `n := 1` | `1` | — |
| 3 | reject "q1" "no" | `err` | — |
| 4 | handler `n := 2` | `err` | — |
| 5 | resolve "q2" 5 | `5` | `log(clean); log(run)` |
| 6 | handler `n := 3` | `5` | — |
| 7 | resolve "q3" 6 | `6` | — |

## Variant: a guess and its revert

```rx
export default component App() {
  source n := 1
  action g() { try { guess n := 5; await fetch("s") } catch (e) {} }
  effect (n > 0, n > 3) { log("run"); return () => { log("clean") } }
  <p>{n}</p>
}
```

| instant | action | frame | effect |
| --- | --- | --- | --- |
| 0 | mount | `1` | `log(run)` |
| 1 | handler `g()` | `5` | `log(clean); log(run)` |
| 2 | reject "s" "no" | `1` | `log(clean); log(run)` |
| 3 | handler `n := 2` | `2` | — |

## Variant: the region ends, the cleanup runs once

```rx
component Child(props: { n: number }) {
  effect (props.n > 0) { log("run"); return () => { log("clean") } }
  <i>{props.n}</i>
}
export default component App() {
  source show := true
  source n := 1
  <p>{if show { <Child n={n} /> }}</p>
}
```

| instant | action | frame | effect |
| --- | --- | --- | --- |
| 0 | mount | `1` | `log(run)` |
| 1 | handler `n := 2` | `2` | — |
| 2 | handler `show := false` | `` | `log(clean)` |
| 3 | handler `n := 3` | `` | — |
| 4 | handler `show := true` | `3` | `log(run)` |

## Variant: a store input

```rx
export default component App() {
  source s := { a: 1, b: 1 }
  effect (s) { log("run " + $0.a); return () => { log("clean") } }
  <p>{s.a}</p>
}
```

| instant | action | frame | effect |
| --- | --- | --- | --- |
| 0 | mount | `1` | `log(run 1)` |
| 1 | handler `s.a := 1` | `1` | — |
| 2 | handler `s.a := 2` | `2` | `log(clean); log(run 2)` |
| 3 | handler `s := { a: 2, b: 1 }` | `2` | — |
| 4 | handler `s.b := 3` | `2` | `log(clean); log(run 2)` |
