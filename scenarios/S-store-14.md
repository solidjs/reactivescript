# S-store-14 — a source with a question that is written by path keeps a loaded list a list

Rules exercised: ST-5, ST-2a, AC-3, H-9.

A source with a question compiles to a store when something writes, guesses or probes it by path (S-store-13). Solid
fixes a store's root as a list or a record when it is made, before the answer lands, so the compiler picks it from the
program: a key, a list type, a number index, `.length`, an array method or `for … in` make it a list (`[]`); anything
else a record (`{}`). Before this, the store always started as a record, so a loaded list became an object with
keys `0`, `1`, … and `rows.map` failed. A refresh to a shorter list drops the rest.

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
