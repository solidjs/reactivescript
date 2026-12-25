# S-store-13 — a saved source is the live store: a whole write updates what was saved

Rules exercised: ST-2a, AC-3, W-3.

A structured source is a store. Passing it, or saving it inside another source, hands over that store, not a copy
of what it held at the time. A whole write `selected := v` updates the store in place, so every saved reference sees
the new contents, as do guesses over it and a write held with an answer (#154). A field saved on its own (`f.sel`) is
a value inside the store: a write of that field, or of the whole store, puts a new value there and the saved one keeps
what it had. To record what was selected at that moment, save a copy: `[...selected]`.

The cases with a source loaded by a question (ST-5) record what happens today and are not a promise: how such a
source is stored is an implementation detail (ST-2a). Today a saved answer keeps what it was when read across a
refresh, whether or not something writes the source by path (#157), except a keyed source written by path: its answer is
reconciled by key into the same list (ST-4a), so a saved one follows it. A whole write `rows := v` is the source's own
setter, as for a `:=` source: it lands inside the list the source holds, so a saved answer follows it.

## Program

```rx
export default component App() {
  source selected := [1, 2]
  source batches := []
  action submit(ids: number[]) { batches := [{ ids: ids }] }
  action nine() { selected[0] := 9 }
  shown = batches.length > 0 ? batches[0].ids.join(",") : "-"
  <p>{shown}/{selected.join(",")}</p>
}
```

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `-/1,2` |
| 1 | handler `submit(selected)` | `1,2/1,2` |
| 2 | handler `selected := [3]` | `3/3` |
| 3 | handler `nine()` | `9/9` |
| 4 | handler `selected := [4, 5]` | `4,5/4,5` |
| 5 | handler `selected := []` | `/` |

## Variant: a copy keeps what was selected

```rx
export default component App() {
  source selected := [1, 2]
  source batches := []
  action submit(ids: number[]) { batches := [{ ids: ids }] }
  shown = batches.length > 0 ? batches[0].ids.join(",") : "-"
  <p>{shown}/{selected.join(",")}</p>
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `-/1,2` |
| 1 | handler `submit([...selected])` | `1,2/1,2` |
| 2 | handler `selected := [3]` | `1,2/3` |
| 3 | handler `selected := []` | `1,2/` |

## Variant: a field saved on its own keeps its values

```rx
export default component App() {
  source f := { sel: [1, 2] }
  source batches := []
  action submit(ids: number[]) { batches := [{ ids: ids }] }
  shown = batches.length > 0 ? batches[0].ids.join(",") : "-"
  <p>{shown}/{f.sel.join(",")}</p>
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `-/1,2` |
| 1 | handler `submit(f.sel)` | `1,2/1,2` |
| 2 | handler `f.sel := [3]` | `1,2/3` |
| 3 | handler `f := { sel: [4] }` | `1,2/4` |

## Variant: a keyed source

```rx
export default component App() {
  source rows key id := [{ id: 1, t: "a" }]
  source saved := []
  action keep(r: { id: number, t: string }[]) { saved := [{ r: r }] }
  shown = saved.length > 0 ? saved[0].r.map(x => x.t).join(",") : "-"
  <p>{shown}/{rows.map(x => x.t).join(",")}</p>
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `-/a` |
| 1 | handler `keep(rows)` | `a/a` |
| 2 | handler `rows := [{ id: 1, t: "b" }, { id: 2, t: "c" }]` | `b,c/b,c` |
| 3 | handler `rows := []` | `/` |

## Variant: a guess shows through the saved store

```rx
export default component App() {
  source selected := [1, 2]
  source batches := []
  action submit(ids: number[]) { batches := [{ ids: ids }] }
  action pick() { try { guess selected := [7]; await fetch("s"); selected := [8] } catch (e) {} }
  shown = batches.length > 0 ? batches[0].ids.join(",") : "-"
  <p>{shown}/{selected.join(",")}</p>
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `-/1,2` |
| 1 | handler `submit(selected)` | `1,2/1,2` |
| 2 | handler `pick()` | `7/7` |
| 3 | resolve "s" 0 | `8/8` |

## Variant: a declined guess

```rx
export default component App() {
  source selected := [1, 2]
  source batches := []
  action submit(ids: number[]) { batches := [{ ids: ids }] }
  action pick() { try { guess selected := [7]; await fetch("s"); selected := [8] } catch (e) {} }
  shown = batches.length > 0 ? batches[0].ids.join(",") : "-"
  <p>{shown}/{selected.join(",")}</p>
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `-/1,2` |
| 1 | handler `submit(selected)` | `1,2/1,2` |
| 2 | handler `pick()` | `7/7` |
| 3 | reject "s" "no" | `1,2/1,2` |

## Variant: a held replacement shows when its answer lands

```rx
export default component App() {
  source selected := [1, 2]
  source batches := []
  action submit(ids: number[]) { batches := [{ ids: ids }] }
  action put() { try { selected := [5]; await fetch("h") } catch (e) {} }
  shown = batches.length > 0 ? batches[0].ids.join(",") : "-"
  <p>{shown}/{selected.join(",")}</p>
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `-/1,2` |
| 1 | handler `submit(selected)` | `1,2/1,2` |
| 2 | handler `put()` | `1,2/1,2` |
| 3 | resolve "h" 1 | `5/5` |

## Variant: a source with a question: a saved answer stays

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action keep(r: string[]) { saved := [{ r: r }] }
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
| 2 | handler `keep(rows)` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `a/c` |

## Variant: written by path, a saved answer still stays (#157)

No handler calls `edit`; its path write makes `rows` a store in the compiled app, which holds the answer one level down, so a refresh replaces it as it does without the write.

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action keep(r: string[]) { saved := [{ r: r }] }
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
| 2 | handler `keep(rows)` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `a/c` |

## Variant: guessed by path, also stays

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action keep(r: string[]) { saved := [{ r: r }] }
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
| 2 | handler `keep(rows)` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `a/c` |

## Variant: guessed whole, stays

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action keep(r: string[]) { saved := [{ r: r }] }
  action again() { refresh rows }
  action swap() { try { guess rows := ["g"]; await fetch("m") } catch (e) {} }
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
| 2 | handler `keep(rows)` | `a/a` |
| 3 | handler `again()` | `a/a` |
| 4 | resolve "l" ["c"] | `a/c` |

## Variant: keyed and written by path, a saved answer follows (today)

```rx
export default component App() {
  source rows key id = await fetch("l")
  source saved := []
  action keep(r: { id: number }[]) { saved := [{ r: r }] }
  action again() { refresh rows }
  action edit() { rows[0].id := 9 }
  shown = saved.length > 0 ? saved[0].r.map(x => x.id).join(",") : "-"
  errored fallback(e) { <p>err</p> } {
    loading fallback { <p>…</p> } { <p>{shown}/{rows.map(x => x.id).join(",")}</p> }
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" [{"id":1}] | `-/1` |
| 2 | handler `keep(rows)` | `1/1` |
| 3 | handler `again()` | `1/1` |
| 4 | resolve "l" [{"id":2},{"id":3}] | `2,3/2,3` |

## Variant: a source with a question, guessed by path and written whole: a saved answer follows

A whole write lands inside the answer the store holds, as a `:=` store's write does (#154), so a saved answer follows it. Before, the compiled app replaced the answer, and Solid 2.0.6 looped when a `pending?` read that source under its guess layer (S-store-16).

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action keep(r: string[]) { saved := [{ r: r }] }
  action put() { rows := ["c"] }
  action edit() { rows[0] := "z" }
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
| 2 | handler `keep(rows)` | `a/a` |
| 3 | handler `put()` | `c/c` |

## Variant: written by path and whole, with no guess: a saved answer follows

```rx
export default component App() {
  source rows = await fetch("l")
  source saved := []
  action keep(r: string[]) { saved := [{ r: r }] }
  action put() { rows := ["c"] }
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
| 2 | handler `keep(rows)` | `a/a` |
| 3 | handler `put()` | `c/c` |

## Variant: keyed, guessed by path and written whole: a saved answer follows

```rx
export default component App() {
  source rows key id = await fetch("l")
  source saved := []
  action keep(r: { id: number }[]) { saved := [{ r: r }] }
  action put() { rows := [{ id: 3 }] }
  action edit() { rows[0].id := 9 }
  action mark() { try { guess rows[0].id := 7; await fetch("m") } catch (e) {} }
  shown = saved.length > 0 ? saved[0].r[0].id : "-"
  errored fallback(e) { <p>err</p> } {
    loading fallback { <p>…</p> } { <p>{shown}/{rows[0].id}</p> }
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" [{"id":1}] | `-/1` |
| 2 | handler `keep(rows)` | `1/1` |
| 3 | handler `put()` | `3/3` |
