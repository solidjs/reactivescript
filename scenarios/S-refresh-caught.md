# S-refresh-caught — `refresh` of an equation that ends in `await … catch`

Rules: AC-4, R-f-4, H-2 (#133).

## Program

```rx
export default component App() {
  a = await fetch("A") catch (e) => e.message
  b = await fetch("B") catch (e) => e.message
  <p>{a} {b}</p>
}
```

`a`'s question is the `await`; the `catch` turns a rejection into its
answer (R-f-4). `refresh a` re-asks that question (AC-4), whether the last
answer was a value or a caught failure. `b` is a question of its own and is
not re-asked.

## Frames

| instant | action                     | frame         |
| ------- | -------------------------- | ------------- |
| 0       | mount                      | ``            |
| 1       | resolve "A" "a1"           | ``            |
| 2       | resolve "B" "b1"           | `a1 b1`       |
| 3       | handler `refresh a`        | `a1 b1`       |
| 4       | reject "A" "down"          | `down b1`     |
| 5       | handler `refresh a`        | `down b1`     |
| 6       | resolve "A" "a2"           | `a2 b1`       |

Instant 3: the re-ask is out; the screen keeps the last answer while it
waits (H-2). Instant 4: the new answer is a failure, caught as `a`'s
value. Instant 5: refreshing after a caught failure asks again, and
instant 6 shows the new answer. `B` is asked once.
