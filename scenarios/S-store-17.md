# S-store-17 — a loaded source is a live store: a saved one follows a refresh, a copy keeps its moment (#157)

Rules exercised: ST-5a, ST-2a, ST-1.

Solid's writable derived value is a store (`createStore(fn, seed)`): whoever saved it holds the store, and a refresh
lands inside it. So `save(rows)` shows the new answer, and `save([...rows])` keeps the old one, whatever else the
program does with `rows`: nothing, an unused path write, an unused path guess, or a `pending? rows[0]` probe.

## Program

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action save(r: string[]) { saved := [{ r: r }] }
  action again() { refresh rows }
  shown = saved.length > 0 ? saved[0].r[0] : "-"
  errored fallback(e) { <p>err</p> } {
    loading fallback { <p>…</p> } { <p>{shown}/{rows[0]}</p> }
  }
}
```

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" ["a"] | `-/a` |
| 2 | handler `save(rows)` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `c/c` |

## Variant: a copy, no path use

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action save(r: string[]) { saved := [{ r: r }] }
  action again() { refresh rows }
  shown = saved.length > 0 ? saved[0].r[0] : "-"
  errored fallback(e) { <p>err</p> } {
    loading fallback { <p>…</p> } { <p>{shown}/{rows[0]}</p> }
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" ["a"] | `-/a` |
| 2 | handler `save([...rows])` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `a/c` |

## Variant: saved, an unused path write

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action save(r: string[]) { saved := [{ r: r }] }
  action again() { refresh rows }
  action edit() { rows[0] := "z" }
  shown = saved.length > 0 ? saved[0].r[0] : "-"
  errored fallback(e) { <p>err</p> } {
    loading fallback { <p>…</p> } { <p>{shown}/{rows[0]}</p> }
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" ["a"] | `-/a` |
| 2 | handler `save(rows)` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `c/c` |

## Variant: a copy, an unused path write

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action save(r: string[]) { saved := [{ r: r }] }
  action again() { refresh rows }
  action edit() { rows[0] := "z" }
  shown = saved.length > 0 ? saved[0].r[0] : "-"
  errored fallback(e) { <p>err</p> } {
    loading fallback { <p>…</p> } { <p>{shown}/{rows[0]}</p> }
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" ["a"] | `-/a` |
| 2 | handler `save([...rows])` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `a/c` |

## Variant: saved, an unused path guess

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action save(r: string[]) { saved := [{ r: r }] }
  action again() { refresh rows }
  action mark() { try { guess rows[0] := "g"; await fetch("m") } catch (e) {} }
  shown = saved.length > 0 ? saved[0].r[0] : "-"
  errored fallback(e) { <p>err</p> } {
    loading fallback { <p>…</p> } { <p>{shown}/{rows[0]}</p> }
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" ["a"] | `-/a` |
| 2 | handler `save(rows)` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `c/c` |

## Variant: a copy, an unused path guess

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action save(r: string[]) { saved := [{ r: r }] }
  action again() { refresh rows }
  action mark() { try { guess rows[0] := "g"; await fetch("m") } catch (e) {} }
  shown = saved.length > 0 ? saved[0].r[0] : "-"
  errored fallback(e) { <p>err</p> } {
    loading fallback { <p>…</p> } { <p>{shown}/{rows[0]}</p> }
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" ["a"] | `-/a` |
| 2 | handler `save([...rows])` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `a/c` |

## Variant: saved, a `pending? rows[0]` probe

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action save(r: string[]) { saved := [{ r: r }] }
  action again() { refresh rows }
  shown = saved.length > 0 ? saved[0].r[0] : "-"
  errored fallback(e) { <p>err</p> } {
    loading fallback { <p>…</p> } { <p>{shown}/{rows[0]}{pending? rows[0] ? "…" : ""}</p> }
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" ["a"] | `-/a` |
| 2 | handler `save(rows)` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `c/c` |

## Variant: a copy, a `pending? rows[0]` probe

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action save(r: string[]) { saved := [{ r: r }] }
  action again() { refresh rows }
  shown = saved.length > 0 ? saved[0].r[0] : "-"
  errored fallback(e) { <p>err</p> } {
    loading fallback { <p>…</p> } { <p>{shown}/{rows[0]}{pending? rows[0] ? "…" : ""}</p> }
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" ["a"] | `-/a` |
| 2 | handler `save([...rows])` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `a/c` |
