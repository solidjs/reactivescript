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
  action edit(k) {
    try { guess items[0].t := "z"; await fetch(k) } catch (e) {}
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

`edit` is never called here: its path guess makes `items` a store (ST-2a).
Without it, the compiled app keeps `items` a signal, and a row's field read
through `for` is a plain object read that `affects` doesn't reach: the
compiled app shows `ab` at instant 1 while the oracle and the interpreter
show `a*b*` (open, found by the fuzzer).
