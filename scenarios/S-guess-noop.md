# S-guess-noop — a guess that changes nothing is no guess

Rules exercised: H-11 (two actions' guesses at one slot; a guess that changes
nothing), AC-3, AC-1, H-2. Found by the compiler-vs-interpreter fuzzer
(`ref/fuzz/`, 2026-12-28).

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
