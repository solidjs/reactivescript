# S-store-14 — a source with a question that is written by path keeps a loaded list a list

Rules exercised: ST-5a, ST-4a, AC-3, H-9.

A source with a question compiles to a store when something writes, guesses or probes it by path. Solid fixes a
store's root as a list or a record when it is made, before the answer lands, and the compiler can't know which the
answer will be (a child may be the only reader, the type may be an alias, the answer may be null first). So the store
holds the answer one level down, `{ v }`, and the source reads `v`. Before this, the store always started as a record,
so a loaded list became an object with keys `0`, `1`, … and `rows.map` failed, and null read as empty. A refresh to a
shorter list drops the rest.

## Program

```rx
export default component App() {
  source rows = await fetch("l")
  action edit() { rows[0].n := 9 }
  action again() { refresh rows }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{rows.length}</p> } }
}
```

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"t":"a","n":1},{"t":"b","n":2}] | `1,2/2` |
| 2 | handler `edit()` | `9,2/2` |
| 3 | handler `again()` | `9,2/2` |
| 4 | resolve "l" [{"t":"c","n":3}] | `3/1` |

## Variant: keyed

```rx
export default component App() {
  source rows key t = await fetch("l")
  action edit() { rows[0].n := 9 }
  action again() { refresh rows }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{rows.length}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"t":"a","n":1},{"t":"b","n":2}] | `1,2/2` |
| 2 | handler `edit()` | `9,2/2` |
| 3 | handler `again()` | `9,2/2` |
| 4 | resolve "l" [{"t":"c","n":3}] | `3/1` |

## Variant: guessed by path

```rx
export default component App() {
  source rows = await fetch("l")
  action mark() { try { guess rows[0].n := 9; await fetch("m"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{rows.length}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"t":"a","n":1},{"t":"b","n":2}] | `1,2/2` |
| 2 | handler `mark()` | `9,2/2` |
| 3 | resolve "m" 0 | `9,2/2` |
| 4 | resolve "l" [{"t":"c","n":3}] | `3/1` |

## Variant: probed by path only

```rx
export default component App() {
  source rows = await fetch("l")
  action again() { refresh rows }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{rows.length}{pending? rows[0] ? "…" : ""}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"t":"a","n":1},{"t":"b","n":2}] | `1,2/2` |
| 2 | handler `again()` | `1,2/2` |
| 3 | resolve "l" [{"t":"c","n":3}] | `3/1` |

## Variant: written plainly and guessed by path, keyed

```rx
export default component App() {
  source rows key t = await fetch("l")
  action mark() { try { guess rows[0].n := 9; await fetch("m"); rows := [{ t: "z", n: 7 }] } catch (e) {} }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{rows.length}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"t":"a","n":1},{"t":"b","n":2}] | `1,2/2` |
| 2 | handler `mark()` | `9,2/2` |
| 3 | resolve "m" 0 | `7/1` |

## Variant: `for … in`, typed

```rx
export default component App() {
  source rows: { t: string }[] = await fetch("l")
  action edit() { rows[0].t := "x" }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{for r in rows { <i>{r.t}</i> }}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"t":"a","n":1},{"t":"b","n":2}] | `ab` |
| 2 | handler `edit()` | `xb` |

## Variant: a loaded record still a record

```rx
export default component App() {
  source user = await fetch("u")
  action edit() { user.name := "B" }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{user.name}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "u" {"name":"A"} | `A` |
| 2 | handler `edit()` | `B` |

## Variant: read only in a child component

```rx
component List(props: { rows: { n: number }[] }) {
  <p>{props.rows.map(r => r.n).join(",")}</p>
}
export default component App() {
  source rows = await fetch("l")
  action edit(i: number) { rows[i].n := 9 }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <List rows={rows} /> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"n":1},{"n":2}] | `1,2` |
| 2 | handler `edit(1)` | `1,9` |

## Variant: a type alias

```rx
type Row = { n: number }
type Rows = Row[]
export default component App() {
  source rows: Rows = await fetch("l")
  action edit() { rows[0].n := 9 }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"n":1},{"n":2}] | `1,2` |
| 2 | handler `edit()` | `9,2` |

## Variant: null, then a list

```rx
export default component App() {
  source rows: { n: number }[] | null = await fetch("l")
  action edit() { try { if (rows != null) { rows[0].n := 9 } } catch (e) {} }
  action again() { refresh rows }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows == null ? "none" : rows.map(r => r.n).join(",")}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" null | `none` |
| 2 | handler `again()` | `none` |
| 3 | resolve "l" [{"n":1},{"n":2}] | `1,2` |
| 4 | handler `edit()` | `9,2` |

## Variant: a saved history is the same with or without a path write

An unused path write makes `rows` a store, and a history saved before a refresh keeps what it saved either way (today's
behaviour for an unkeyed source, ST-2a: not a promise).

```rx
export default component App() {
  source rows = await fetch("l")
  source history := []
  action keep(r: { n: number }[]) { history := [...history, r] }
  action again() { refresh rows }
  action edit() { rows[0] := { n: 0 } }
  shown = history.map(h => h.map(x => x.n).join(",")).join(";")
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>…</p> } { <p>{shown}/{rows.map(x => x.n).join(",")}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" [{"n":1}] | `/1` |
| 2 | handler `keep(rows)` | `1/1` |
| 3 | handler `again()` | `1/1` |
| 4 | resolve "l" [{"n":2},{"n":3}] | `1/2,3` |
| 5 | handler `keep(rows)` | `1;2,3/2,3` |

## Variant: the same history without the write

```rx
export default component App() {
  source rows = await fetch("l")
  source history := []
  action keep(r: { n: number }[]) { history := [...history, r] }
  action again() { refresh rows }
  shown = history.map(h => h.map(x => x.n).join(",")).join(";")
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>…</p> } { <p>{shown}/{rows.map(x => x.n).join(",")}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "l" [{"n":1}] | `/1` |
| 2 | handler `keep(rows)` | `1/1` |
| 3 | handler `again()` | `1/1` |
| 4 | resolve "l" [{"n":2},{"n":3}] | `1/2,3` |
| 5 | handler `keep(rows)` | `1;2,3/2,3` |

