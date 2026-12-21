# S-held-transient — reading the value an action restores

Rules exercised: AC-1j, AC-1, R-9, W-4.

## Program

```rx
export default component App() {
  source busy := false
  action save() {
    if (latest busy == false) {
      busy := true
      let r = await fetch("save") catch (e) => ""
      busy := false
    }
  }
  <p>{latest busy ? "saving" : "idle"}</p>
}
```

The first write has a reader. A second run sees it through `latest` and
leaves the request alone. A plain read sees the committed value, which is
false at both ends of the change. The label opts into the held value too.

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `idle` |
| 1 | handler `save()` | `saving` |
| 2 | handler `save()` | `saving` |
| 3 | resolve "save" "ok" | `idle` |

## Rejected variants

```rx
-- reject: HELD_TRANSIENT_READ
export default component App() {
  source busy := false
  action save() {
    if (latest busy == false) {
      busy := true
      let r = await fetch("save") catch (e) => ""
      busy := false
    }
  }
  <button disabled={busy} onClick={() => { save() }}>save</button>
}
```

The guard prevents duplicate requests. The button stays enabled.

```rx
-- reject: HELD_TRANSIENT_READ
export default component App() {
  source status := "idle"
  action run() {
    status := "saving"
    let r = await fetch("save") catch (e) => ""
    status := "idle"
  }
  <p>{status == "saving" ? "wait" : "ready"}</p>
}
```

```rx
-- types: TS2345
export default component App() {
  source busy := false
  <button onClick={() => { if (latest busy == false) { busy := "yes" } }}>save</button>
}
```

Testing the held value does not narrow the write target to `false`.
A boolean write is still legal, and a string still fails the type check.
