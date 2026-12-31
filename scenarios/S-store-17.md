# S-store-17 — a keyed equation keeps its own rows and never writes into a source

Rules exercised: ST-4a, E-2, W-1.

A keyed equation (`documents key doc = …`) reconciles each new result by key (ST-4a): a row whose key stays keeps its
identity and takes the new values. Those rows are the equation's own. When the result switches to another source's
row under the same key, the equation's row takes that row's values, and neither source changes: an equation never
writes (W-1), nested records included (#166). A path write to a source the equation shows still shows through it.

Only values are checked here. When a live source record is replaced under the same key, the oracle and compiled
apps remount the row (#165, Solid's `createProjection`), so start/stop effects of a row's region differ between runners
for now.

## Program

```rx
export default component App() {
  source a := [{ doc: 1, value: 1 }]
  source b := [{ doc: 1, value: 2 }]
  source pick := 1
  documents key doc = pick == 1 ? a : b
  action editA() { a[0].value := 5 }
  action editB() { b[0].value := 7 }
  <p>{documents.map(d => d.value).join(",")}/{a[0].value}/{b[0].value}</p>
}
```

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `1/1/2` |
| 1 | handler `pick := 2` | `2/1/2` |
| 2 | handler `pick := 1` | `1/1/2` |
| 3 | handler `editA()` | `5/5/2` |
| 4 | handler `pick := 2` | `2/5/2` |
| 5 | handler `editB()` | `7/5/7` |
| 6 | handler `pick := 1` | `5/5/7` |

## Variant: nested records

```rx
export default component App() {
  source a := [{ doc: 1, meta: { n: 1 } }]
  source b := [{ doc: 1, meta: { n: 2 } }]
  source pick := 1
  documents key doc = pick == 1 ? a : b
  action editA() { a[0].meta.n := 5 }
  <p>{documents.map(d => d.meta.n).join(",")}/{a[0].meta.n}/{b[0].meta.n}</p>
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `1/1/2` |
| 1 | handler `pick := 2` | `2/1/2` |
| 2 | handler `pick := 1` | `1/1/2` |
| 3 | handler `editA()` | `5/5/2` |
| 4 | handler `pick := 2` | `2/5/2` |
| 5 | handler `pick := 1` | `5/5/2` |

## Variant: a filter that picks one row per key

`rows` holds two rows under the key `1`; the equation shows one of them, chosen by `pick`. Switching hands the same
key a different source row: the equation's row takes its values, and both source rows keep theirs.

```rx
export default component App() {
  source rows := [{ doc: 1, v: 1, value: 10 }, { doc: 1, v: 2, value: 20 }, { doc: 2, v: 1, value: 30 }]
  source pick := 1
  documents key doc = rows.filter(r => r.v == pick || r.doc == 2)
  action edit() { rows[1].value := 25 }
  <p>{documents.map(d => d.value).join(",")}/{rows.map(r => r.value).join(",")}</p>
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `10,30/10,20,30` |
| 1 | handler `pick := 2` | `20,30/10,20,30` |
| 2 | handler `pick := 1` | `10,30/10,20,30` |
| 3 | handler `pick := 2` | `20,30/10,20,30` |
| 4 | handler `edit()` | `25,30/10,25,30` |
| 5 | handler `pick := 1` | `10,30/10,25,30` |
