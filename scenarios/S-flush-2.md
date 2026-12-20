# S-flush-2 — each `onFlush` callback is its own instant

Rules exercised: EF-8, H-2, AC-1; Solid `onFlush` (solidjs/solid#4764, #121).

## Program

```rx
export default component App() {
  source x := 0
  source y := 0
  action start() {
    x := 1
    let r = await fetch("save") catch (e) => ""
  }
  <p>{x}:{y}</p>
}
```

`start` holds `x := 1` until `save` answers. A later run schedules two
callbacks: the first writes `x`, the second `y`.

## Frames

| instant | action                                                          | frame |
| ------- | --------------------------------------------------------------- | ----- |
| 0       | mount                                                           | `0:0` |
| 1       | handler `start()`                                               | `0:0` |
| 2       | handler `onFlush(() => { x := 2 }); onFlush(() => { y := 1 })`  | `0:0` |
| 3       | (flush)                                                         | `0:0` |
| 4       | (flush)                                                         | `0:1` |
| 5       | resolve "save" "ok"                                             | `2:1` |

Instant 3: the first callback is a run of its own, and `x := 2` writes a
slot `start` holds, so it joins that hold (H-2) and the screen keeps `0:0`.
Instant 4: the second callback is another run and another instant, as
Solid flushes each callback on its own (EF-8), so `y := 1` joins nothing
and shows now, while `save` is still pending. Instant 5: the hold commits,
and `x` lands at `2` (the later write, W-6).

## Variant: one callback, one instant

| instant | action                                                  | frame |
| ------- | ------------------------------------------------------- | ----- |
| 2       | handler `onFlush(() => { x := 2; y := 1 })`             | `0:0` |
| 3       | (flush)                                                 | `0:0` |
| 4       | resolve "save" "ok"                                     | `2:1` |

Both writes are one run's, so they are one instant (W-3): `x := 2` joins the
hold, and `y := 1` waits with it until `save` answers. To let `y` show now,
give it its own callback, as above.
