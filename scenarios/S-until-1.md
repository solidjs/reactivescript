# S-until-1 — until waits through pending reads in an object result (AC-6)

## Program

```rx
export default component App() {
  source n := 1
  source out := "-"
  temperature = await fetch("t" + n)
  action go() {
    try {
      const reading = await until(() => ({ value: temperature }))
      out := "got " + reading.value
    } catch (e) { out := "failed" }
  }
  action pos() {
    try {
      const v = await until(() => temperature > 0)
      out := "pos " + v
    } catch (e) { out := "failed" }
  }
  errored fallback(e) { <p>error</p> } { <p>{temperature}</p> }
  <b>{out}</b>
}
```

## Frames

| instant | action | frame |
| - | - | - |
| 0 | mount | `` |
| 1 | resolve "t1" 5 | `5-` |
| 2 | handler `n := 2` | `5-` |
| 3 | handler `go()` | `5-` |
| 4 | handler `n := 3` | `5-` |
| 5 | resolve "t2" 7 | `5-` |
| 6 | resolve "t3" 0 | `0got 0` |
| 7 | handler `go()` | `0got 0` |
| 8 | handler `pos()` | `0got 0` |
| 9 | handler `n := 4` | `0got 0` |
| 10 | resolve "t4" 9 | `9pos true` |

## Variant: null and failure

| instant | action | frame |
| - | - | - |
| 0 | mount | `` |
| 1 | resolve "t1" 5 | `5-` |
| 2 | handler `n := 2` | `5-` |
| 3 | handler `go()` | `5-` |
| 4 | resolve "t2" null | `nullgot null` |

## Variant: failure

| instant | action | frame |
| - | - | - |
| 0 | mount | `` |
| 1 | resolve "t1" 5 | `5-` |
| 2 | handler `n := 2` | `5-` |
| 3 | handler `go()` | `5-` |
| 4 | reject "t2" "no" | `errorfailed` |
