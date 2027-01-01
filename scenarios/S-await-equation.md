# S-await-equation — one reading follows a superseding request (AC-1)

## Program

```rx
export default component App() {
  source n := 1
  source out := "-"
  temperature = await fetch("t" + n)
  action reload() { refresh temperature }
  action go() {
    try {
      const reading = await temperature
      out := "got " + reading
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

## Variant: null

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

## Variant: an earlier refresh is still answering

| instant | action | frame |
| - | - | - |
| 0 | mount | `` |
| 1 | resolve "t1" 5 | `5-` |
| 2 | handler `reload()` | `5-` |
| 3 | handler `go()` | `5-` |
| 4 | resolve "t1" 7 | `7got 7` |
