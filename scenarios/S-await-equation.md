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

## Variant program: a keyed equation

```rx
export default component App() {
  source n := 1
  source out := "-"
  rows key id = await fetch("t" + n)
  action reload() { refresh rows }
  action go() {
    try {
      const r = await rows
      out := "got " + r.map(i => i.t).join(",")
    } catch (e) { out := "failed" }
  }
  errored fallback(e) { <p>error</p> } { <p>{rows.map(i => i.t).join(",")}</p> }
  <b>{out}</b>
}
```

| instant | action | frame |
| - | - | - |
| 0 | mount | `` |
| 1 | resolve "t1" [{"id":1,"t":"a"}] | `a-` |
| 2 | handler `n := 2` | `a-` |
| 3 | handler `go()` | `a-` |
| 4 | resolve "t2" [{"id":1,"t":"b"}] | `bgot b` |
| 5 | handler `reload()` | `bgot b` |
| 6 | handler `go()` | `bgot b` |
| 7 | resolve "t2" [{"id":1,"t":"c"}] | `cgot c` |
| 8 | handler `n := 3` | `cgot c` |
| 9 | handler `go()` | `cgot c` |
| 10 | reject "t3" "no" | `errorfailed` |

A keyed equation is a store, which is pending only where it is read. The wait reads it whole and hands
out a copy, as `latest` does.
