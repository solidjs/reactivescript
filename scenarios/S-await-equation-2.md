# S-await-equation-2 — an action's own input write, then await of the equation (AC-1)

## Program

```rx
export default component App() {
  source n := 1
  source out := "-"
  temperature = await fetch("t" + n)
  action go() {
    try {
      n := 2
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
| 2 | handler `go()` | `5-` |
| 3 | resolve "t2" 8 | `8got 8` |

## Variant program: a write the equation doesn't read

```rx
export default component App() {
  source n := 1
  source out := "-"
  source note := ""
  temperature = await fetch("t" + n)
  action go() {
    try {
      note := "asked"
      const reading = await temperature
      out := "got " + reading
    } catch (e) { out := "failed" }
  }
  errored fallback(e) { <p>error</p> } { <p>{temperature}</p> }
  <b>{out}{note}</b>
}
```

| instant | action | frame |
| - | - | - |
| 0 | mount | `` |
| 1 | resolve "t1" 5 | `5-` |
| 2 | handler `go()` | `5got 5asked` |

## Variant program: through a derived equation

```rx
export default component App() {
  source n := 1
  source out := "-"
  temperature = await fetch("t" + n)
  doubled = temperature * 2
  action go() {
    try {
      n := 2
      const reading = await doubled
      out := "got " + reading
    } catch (e) { out := "failed" }
  }
  errored fallback(e) { <p>error</p> } { <p>{doubled}</p> }
  <b>{out}</b>
}
```

| instant | action | frame |
| - | - | - |
| 0 | mount | `` |
| 1 | resolve "t1" 5 | `10-` |
| 2 | handler `go()` | `10-` |
| 3 | resolve "t2" 8 | `16got 16` |
