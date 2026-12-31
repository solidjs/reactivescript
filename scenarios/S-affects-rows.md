# S-affects-rows — `affects` pends a row's field read through `for`

Rules exercised: AC-5 (affects), R-9 (`pending?`), RG-2 (rows). Found by the
compiler-vs-interpreter fuzzer (`ref/fuzz/`, 2026-12-28).

## Program

```rx
export default component App() {
  source items := [{ id: 1, t: "a" }, { id: 2, t: "b" }]
  action save(k) {
    affects items
    try { await fetch(k) } catch (e) {}
  }

  <ul>{for r in items { <li>{r.t}{pending? r.t ? "*" : ""}</li> }}</ul>
}
```

## Frames

| instant | action              | frame    |
| ------- | ------------------- | -------- |
| 0       | mount               | `ab`     |
| 1       | handler `save("s")` | `a*b*`   |
| 2       | resolve "s" 0       | `ab`     |

`affects items` declares that work in flight will change the list, so every
probe of it is pending, a row's field included.

The compiled app's `:=` list is a signal holding a store; `affects` used to
reach only the signal, so a row's field showed `ab` at instant 1 (found by
the fuzzer). It now pends the store too.
