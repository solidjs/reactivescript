# S-guess-self-write — Reusing rows of a writable source

Rules exercised: ST-2a, AC-3, W-4.

## Program

```rx
export default component App() {
  source rows := [{ id: 1, t: "A" }]
  action preview() {
    try { guess rows[0].t := "X"; await fetch("save") } catch {}
  }
  action append() {
    rows := [...rows, { id: 2, t: rows[0].t + "B" }]
  }
  action finish() {
    rows[0].t := rows[1].t + "C"
  }

  <p>{rows[0].t}</p>
}
```

## Frames

| instant | action              | frame |
| ------- | ------------------- | ----- |
| 0       | mount               | `A`   |
| 1       | handler `append()`  | `A`   |
| 2       | handler `finish()`  | `ABC` |

The unused guess creates an optimistic view. Reusing the first row in a
root replacement must leave that row writable through the same source.

## Variant: append during a preview

| instant | action                | frame |
| ------- | --------------------- | ----- |
| 0       | mount                 | `A`   |
| 1       | handler `preview()`   | `X`   |
| 2       | handler `append()`    | `X`   |
| 3       | resolve "save" 0      | `A`   |
| 4       | handler `finish()`    | `ABC` |

While the preview shows X, the append reads A from the committed first
row. The final ABC checks both that the appended row used A and that
the original row still accepts a path write after the preview ends.
