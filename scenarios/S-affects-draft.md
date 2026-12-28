# S-affects-draft — `affects` on a draft equation

Rules exercised: AC-5, ST-3.

## Program

```rx
export default component App() {
  source id := 1
  rows = draft(pre rows -> {}) {
    d[id] := true
  }
  action re(k: string) {
    try {
      affects rows
      await fetch(k)
    } catch (e) { }
  }
  <p>{rows[1] ? "y" : "n"}{pending? rows ? "!" : ""}</p>
}
```

A draft equation lowers to a projection. An action that declares it (`affects rows`) makes `pending? rows` true until
the action ends (AC-5).

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `y` |
| 1 | handler `re("s")` | `y!` |
| 2 | resolve "s" 0 | `y` |

The compiled runtime handed `affects` the draft's accessor, a wrapper around its projection (as for a keyed equation,
S-affects-keyed-equation). Solid's development build refused it, the action's `catch` swallowed the error, and the
fetch was never asked.
