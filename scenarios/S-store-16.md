# S-store-16 — a whole write to a guessed store that is written by path

Rules exercised: ST-5a, AC-3, W-6, H-9.

A source with a question that is guessed and written (or guessed) by path is a store under an optimistic layer. A whole
write — a functional one that adds a row, or a new list — lands in that store while `pending? rows` and an equation read it;
the screen takes it at once (#158 regression: the page hung there on Solid 2.0.6). A whole guess and a declined guess
replace the list under the same readers.

## Program

```rx
export default component App() {
  source rows key id = await fetch("l")
  total = rows.reduce((n, r) => n + r.n, 0)
  action edit() { rows[0].n := 9 }
  action add() { rows := rs => [...rs, { id: 7, n: 7 }] }
  action put() { rows := [{ id: 5, n: 5 }] }
  action clear() { try { guess rows := []; affects rows; await fetch("s"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{pending? rows ? "p" : ""}/{total}</p> } }
}
```

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"id":1,"n":1},{"id":2,"n":2}] | `1,2//3` |
| 2 | handler `edit()` | `9,2//11` |
| 3 | handler `add()` | `9,2,7//18` |
| 4 | handler `put()` | `5//5` |
| 5 | handler `clear()` | `/p/0` |
| 6 | reject "s" "no" | `5//5` |


## Variant: unkeyed

```rx
export default component App() {
  source rows = await fetch("l")
  total = rows.reduce((n, r) => n + r.n, 0)
  action edit() { rows[0].n := 9 }
  action add() { rows := rs => [...rs, { id: 7, n: 7 }] }
  action put() { rows := [{ id: 5, n: 5 }] }
  action clear() { try { guess rows := []; affects rows; await fetch("s"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{pending? rows ? "p" : ""}/{total}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"id":1,"n":1},{"id":2,"n":2}] | `1,2//3` |
| 2 | handler `edit()` | `9,2//11` |
| 3 | handler `add()` | `9,2,7//18` |
| 4 | handler `put()` | `5//5` |
| 5 | handler `clear()` | `/p/0` |
| 6 | reject "s" "no" | `5//5` |


## Variant: keyed, a path guess

```rx
export default component App() {
  source rows key id = await fetch("l")
  total = rows.reduce((n, r) => n + r.n, 0)
  action edit() { try { guess rows[0].n := 9; await fetch("e"); refresh rows } catch (e) {} }
  action add() { rows := rs => [...rs, { id: 7, n: 7 }] }
  action put() { rows := [{ id: 5, n: 5 }] }
  action clear() { try { guess rows := []; affects rows; await fetch("s"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{pending? rows ? "p" : ""}/{total}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"id":1,"n":1},{"id":2,"n":2}] | `1,2//3` |
| 2 | handler `edit()` | `9,2//11` |
| 3 | resolve "e" 1 | `9,2//11` |
| 4 | resolve "l" [{"id":1,"n":9},{"id":2,"n":2}] | `9,2//11` |
| 5 | handler `add()` | `9,2,7//18` |
| 6 | handler `put()` | `5//5` |
| 7 | handler `clear()` | `/p/0` |
| 8 | reject "s" "no" | `5//5` |


## Variant: unkeyed, a path guess

```rx
export default component App() {
  source rows = await fetch("l")
  total = rows.reduce((n, r) => n + r.n, 0)
  action edit() { try { guess rows[0].n := 9; await fetch("e"); refresh rows } catch (e) {} }
  action add() { rows := rs => [...rs, { id: 7, n: 7 }] }
  action put() { rows := [{ id: 5, n: 5 }] }
  action clear() { try { guess rows := []; affects rows; await fetch("s"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{pending? rows ? "p" : ""}/{total}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"id":1,"n":1},{"id":2,"n":2}] | `1,2//3` |
| 2 | handler `edit()` | `9,2//11` |
| 3 | reject "e" "no" | `1,2//3` |
| 4 | handler `add()` | `1,2,7//10` |
| 5 | handler `put()` | `5//5` |
| 6 | handler `clear()` | `/p/0` |
| 7 | reject "s" "no" | `5//5` |

## Variant: a source whose question is a constant

```rx
export default component App() {
  source rows key id = []
  total = rows.reduce((n, r) => n + r.n, 0)
  action edit() { rows[0].n := 9 }
  action add() { rows := rs => [...rs, { id: 7, n: 7 }] }
  action put() { rows := [{ id: 5, n: 5 }] }
  action clear() { try { guess rows := []; affects rows; await fetch("s"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{pending? rows ? "p" : ""}/{total}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `//0` |
| 1 | handler `add()` | `7//7` |
| 2 | handler `edit()` | `9//9` |
| 3 | handler `put()` | `5//5` |
| 4 | handler `clear()` | `/p/0` |
| 5 | reject "s" "no" | `5//5` |

## Variant: an unkeyed refresh with all-new rows

```rx
export default component App() {
  source rows = await fetch("l")
  total = rows.reduce((n, r) => n + r.n, 0)
  action edit() { try { guess rows[0].n := 9; await fetch("e") } catch (e) {} }
  action again() { refresh rows }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{pending? rows ? "p" : ""}/{total}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"id":1,"n":1},{"id":2,"n":2}] | `1,2//3` |
| 2 | handler `again()` | `1,2//3` |
| 3 | resolve "l" [{"id":3,"n":3},{"id":4,"n":4},{"id":5,"n":5}] | `3,4,5//12` |

## Variant: null, then a list, then null

```rx
export default component App() {
  source rows = await fetch("l")
  total = (rows ?? []).reduce((n, r) => n + r.n, 0)
  action edit() { try { guess rows[0].n := 9; await fetch("e") } catch (e) {} }
  action again() { refresh rows }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{(rows ?? []).map(r => r.n).join(",")}/{pending? rows ? "p" : ""}/{total}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" null | `//0` |
| 2 | handler `again()` | `//0` |
| 3 | resolve "l" [{"id":1,"n":1},{"id":2,"n":2}] | `1,2//3` |
| 4 | handler `again()` | `1,2//3` |
| 5 | resolve "l" null | `//0` |
