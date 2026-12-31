# S-hold-8 — an action's re-ask holds its change, with or without a guess

Rules exercised: AC-4 (refresh), AC-5 (affects), AC-1, AC-7. Found by the
compiler-vs-interpreter fuzzer (`ref/fuzz/`, 2026-12-28): Solid's transition
waits for the refresh it started, so the catch's message shows with the
re-asked list. The interpreter used to hold only an action that guessed.

## Program

```rx
export default component App() {
  rows = await fetch("list")
  source err := ""
  action add(k) {
    try { await fetch(k) } catch (e) { err := e.message }
    refresh rows
  }
  action reload() {
    affects rows
    refresh rows
  }

  errored fallback(e) { <p>error</p> } {
    <p>{err}/{rows.length}{pending? rows ? "~" : ""}</p>
  }
}
```

## Frames

| instant | action                  | frame    |
| ------- | ----------------------- | -------- |
| 0       | mount                   | ``       |
| 1       | resolve "list" [1]      | `/1`    |
| 2       | handler `add("a")`      | `/1`    |
| 3       | reject "a" "no"         | `/1`    |
| 4       | resolve "list" [1, 2]   | `no/2`  |

Instant 3: the save failed and the body has returned, but its re-ask is out,
so the message waits. Instant 4: message and list land in one frame.

## Variant: `affects` with a re-ask and no `await`

| instant | action                  | frame    |
| ------- | ----------------------- | -------- |
| 2       | handler `reload()`      | `/1~`   |
| 3       | resolve "list" [1, 2]   | `/2`    |

The body returns at once; the change waits for the re-ask, so `pending?`
stays true until it lands.
