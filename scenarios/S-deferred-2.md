# S-deferred-2 — a deferred question whose rejection is an answer

Rules exercised: R-f-4 (a catch on the await), V-16 and H-1 (declared lag), AC-4 (refresh is quiet).

## Program

```rx
export default component App() {
  source n := 1
  deferred x = await fetch("t" + n) catch (e) => 0
  action next() { n := n + 1 }
  action again() { refresh x }
  <p>{n}:{x} {pending? x ? "busy" : "idle"}</p>
}
```

## Frames

| instant | action | frame |
| - | - | - |
| 0 | mount | `` |
| 1 | reject "t1" "no" | `1:0 idle` |
| 2 | handler `next()` | `2:0 busy` |
| 3 | resolve "t2" 20 | `2:20 idle` |
| 4 | handler `again()` | `2:20 idle` |
| 5 | reject "t2" "no" | `2:0 idle` |
| 6 | handler `next()` | `3:0 busy` |
| 7 | resolve "t3" 30 | `3:30 idle` |
