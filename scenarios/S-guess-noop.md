# S-guess-noop — a guess that changes nothing is no guess

Rules exercised: H-11 (two actions' guesses at one slot; a guess that changes
nothing), AC-3, AC-1, H-2, D-33. Found by the compiler-vs-interpreter fuzzer
(`ref/fuzz/`, 2026-12-28).

A guess that changes nothing is no guess of its own. On a list or record it
still joins an open action whose live guess added, removed or replaced the
list's rows (Solid's store/optimistic.ts `settle`, D-33). A live guess on one
row's field joins nothing this way. The last three variants.

## Program

```rx
export default component App() {
  source err := ""
  source n := 0
  action save(k, v) {
    guess err := ""
    try { await fetch(k) } catch (e) { err := e.message }
    n := v
  }

  <p>[{err}] {n}</p>
}
```

`err` is already `""`, so neither save's guess changes anything. Solid writes
no override for it, and the two saves stay apart: each lands when its own
answer comes back.

## Frames

| instant | action                  | frame     |
| ------- | ----------------------- | --------- |
| 0       | mount                   | `[] 0`    |
| 1       | handler `save("a", 1)`  | `[] 0`    |
| 2       | handler `save("b", 2)`  | `[] 0`    |
| 3       | reject "a" "no"         | `[no] 1`  |
| 4       | resolve "b" 0           | `[no] 2`  |

Instant 3: the first save fails and lands on its own, its message with it;
the second is still out. Instant 4: the second lands; it never wrote `err`.

## Variant program: the guess hides an error, so the saves are one

```rx
export default component App() {
  source err := "old"
  source n := 0
  action save(k, v) {
    guess err := ""
    try { await fetch(k) } catch (e) { err := e.message }
    n := v
  }

  <p>[{err}] {n}</p>
}
```

| instant | action                  | frame     |
| ------- | ----------------------- | --------- |
| 0       | mount                   | `[old] 0` |
| 1       | handler `save("a", 1)`  | `[] 0`    |
| 2       | handler `save("b", 2)`  | `[] 0`    |
| 3       | reject "a" "no"         | `[] 0`    |
| 4       | resolve "b" 0           | `[no] 2`  |

Both guesses change `err`, so they are two proposals for one slot: the
saves land together (S-guess-error-1).

## Variant program: a list guess that removes nothing, over another add's guess

```rx
export default component App() {
  source items := [{ id: 1, t: "a" }]
  source n := 0
  action add(k, id, v) {
    guess items := xs => [...xs, { id: id, t: "g" }]
    try {
      await fetch(k)
      items := xs => [...xs, { id: id, t: "g" }]
    } catch (e) {
    }
    n := v
  }
  action del(k, id, v) {
    guess items := xs => xs.filter(x => x.id != id)
    try {
      await fetch(k)
    } catch (e) {
    }
    n := v
  }

  <p>{items.map(r => r.id).join(",")} {n}</p>
}
```

| instant | action                   | frame   |
| ------- | ------------------------ | ------- |
| 0       | mount                    | `1 0`   |
| 1       | handler `add("a", 6, 1)` | `1,6 0` |
| 2       | handler `del("b", 99, 2)`| `1,6 0` |
| 3       | resolve "a" 0            | `1,6 0` |
| 4       | resolve "b" 0            | `1,6 2` |

The delete removes nothing (no row 99), but its filter ran over the list with
the add's guessed row in it, so the two actions are one hold: the add's
answer at instant 3 waits for the delete.

## Variant program: the same two actions, the delete first

```rx
export default component App() {
  source items := [{ id: 1, t: "a" }]
  source n := 0
  action add(k, id, v) {
    guess items := xs => [...xs, { id: id, t: "g" }]
    try {
      await fetch(k)
      items := xs => [...xs, { id: id, t: "g" }]
    } catch (e) {
    }
    n := v
  }
  action del(k, id, v) {
    guess items := xs => xs.filter(x => x.id != id)
    try {
      await fetch(k)
    } catch (e) {
    }
    n := v
  }

  <p>{items.map(r => r.id).join(",")} {n}</p>
}
```

| instant | action                   | frame   |
| ------- | ------------------------ | ------- |
| 0       | mount                    | `1 0`   |
| 1       | handler `del("b", 99, 2)`| `1 0`   |
| 2       | handler `add("a", 6, 1)` | `1,6 0` |
| 3       | resolve "b" 0            | `1,6 2` |
| 4       | resolve "a" 0            | `1,6 1` |

The other order: when the delete ran there was no other guess to read, so it
joined nothing, and it lands on its own at instant 3 while the add's guess
still shows.

## Variant program: a list guess that removes nothing, beside a guess on one row's field

```rx
export default component App() {
  source items := [{ id: 1, t: "a" }]
  source n := 0
  action ren(k) {
    guess items[0].t := "g"
    try {
      await fetch(k)
    } catch (e) {
    }
    n := 1
  }
  action noop(k) {
    guess items := xs => xs.filter(x => x.t != "zz")
    try {
      await fetch(k)
    } catch (e) {
    }
    n := 2
  }

  <p>{items.map(r => r.id + r.t).join(",")} {n}</p>
}
```

| instant | action           | frame  |
| ------- | ---------------- | ------ |
| 0       | mount            | `1a 0` |
| 1       | handler `ren("a")`  | `1g 0` |
| 2       | handler `noop("b")` | `1g 0` |
| 3       | resolve "a" 0    | `1a 1` |
| 4       | resolve "b" 0    | `1a 2` |

The filter reads every row's `t`, the guessed one included, and removes
nothing. The rename's guess is on one row's field, not on the list's rows, so
the two actions stay apart: the rename lands alone at instant 3, and its
guess ends because it never wrote `t`.
