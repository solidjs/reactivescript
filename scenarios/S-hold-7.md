# S-hold-7 — a re-asked list's rows wait for the hold its answer lands in

Rules exercised: AC-4 (a refresh in an open change lands into it, D-31),
H-11 (guesses at one slot join their holds), H-8, RG-2 (rows). Found by the
compiler-vs-interpreter fuzzer (`ref/fuzz/`, 2026-12-28).

## Program

```rx
export default component App() {
  source busy := false
  rows = await fetch("list")
  action save(k) {
    guess busy := true
    try { await fetch(k) } catch (e) {}
    refresh rows
  }
  action reload() {
    guess busy := true
    refresh rows
  }

  errored fallback(e) { <p>error</p> } {
    <p>{busy ? "busy" : "idle"}:{for r in rows { <i>{r}</i> }}</p>
  }
}
```

## Frames

| instant | action                      | frame       |
| ------- | --------------------------- | ----------- |
| 0       | mount                       | ``          |
| 1       | resolve "list" [1]          | `idle:1`    |
| 2       | handler `save("a")`         | `busy:1`    |
| 3       | resolve "a" 0               | `busy:1`    |
| 4       | handler `save("b")`         | `busy:1`    |
| 5       | resolve "list" [1, 2]       | `busy:1`    |
| 6       | resolve "b" 0               | `busy:1`    |
| 7       | resolve "list" [1, 2, 3]    | `idle:123`  |

Instant 4: the second save guesses `busy` while the first's guess is live,
so the two holds are one. Instant 5: the first save's re-ask lands into that
hold: the new rows wait for it, as text does (the interpreter used to attach
rows at the landing). Instant 7: the second save's re-ask lands and the
hold commits.

## Variant: an action with no `await` that re-asks

| instant | action                      | frame       |
| ------- | --------------------------- | ----------- |
| 2       | handler `reload()`          | `busy:1`    |
| 3       | resolve "list" [1, 2]       | `idle:12`   |

The body returns at once, but its re-ask holds the change (AC-4). Instant 3:
the answer lands and the change commits with it (the interpreter used to
lose the answer here).
