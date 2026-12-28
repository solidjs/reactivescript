# S-guess-joined-end — one action's end keeps another's guess

Rules exercised: H-11 (two actions' guesses at one slot join their holds;
each guess lives as long as its own action's hold), D-34 (the body-end
correction), H-6. Found by the compiler-vs-interpreter fuzzer (`ref/fuzz/`,
2026-12-28).

## Program

```rx
export default component App() {
  source items := [{ id: 1, t: "a" }, { id: 2, t: "b" }]
  source sel := 1
  detail = await fetch(`i${sel}`)
  action flip(k) {
    try { guess items := xs => xs.toReversed(); await fetch(k) } catch (e) {}
  }
  action rename(k, id, t) {
    try { guess items := xs => xs.map(r => r.id === id ? { ...r, t: t } : r); await fetch(k) } catch (e) {}
  }

  <ul>{for r in items { <li>{r.id}:{r.t}</li> }}</ul>
  errored fallback(e) { <p>error</p> } {
    {loading on(sel) fallback { <p>…</p> } { <p>{detail}</p> }}
  }
}
```

## Frames

| instant | action                         | frame        |
| ------- | ------------------------------ | ------------ |
| 0       | mount                          | `1:a2:b…`    |
| 1       | resolve "i1" "D1"              | `1:a2:bD1`   |
| 2       | handler `rename("r", 2, "q")`  | `1:a2:qD1`   |
| 3       | handler `flip("f")`            | `2:q1:aD1`   |
| 4       | handler `sel := 2`             | `2:q1:a…`    |
| 5       | handler `flip("g")`            | `1:a2:q…`    |
| 6       | resolve "g" 0                  | `1:a2:q…`    |
| 7       | resolve "f" 0                  | `1:a2:q…`    |
| 8       | resolve "i2" "D2"              | `1:a2:qD2`   |

The three actions guess the whole list, so their holds are one. Instants 6
and 7: both flips end, and the body-end correction takes back only their
own guesses. The rename is still out, so its guess stays (the interpreter
used to drop it here and later showed a row as `undefined:undefined`).
