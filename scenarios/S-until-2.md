# S-until-2 — until while a refresh of what it reads is out (AC-6, AC-4)

## Program

```rx
export default component App() {
  source out := "-"
  temperature = await fetch("t")
  action re() { refresh temperature }
  action go() {
    try {
      const reading = await until(() => ({ value: temperature }))
      out := "got " + reading.value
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
| 1 | resolve "t" 5 | `5-` |
| 2 | handler `re()` | `5-` |
| 3 | handler `go()` | `5-` |
| 4 | resolve "t" 7 | `7got 7` |
