# S-guess-overlap — a third functional guess after one of two replies

Rules exercised: H-11, AC-3, W-6. A functional guess uses the value on screen.

## Program

```rx
export default component App() {
  source cards := "a"
  action add(id) {
    guess cards := v => v + id
    let r = await fetch(id) catch (e) => ""
    cards := v => v + id
  }
  <p>{cards}</p>
}
```

## Frames

| instant | action | frame |
| --- | --- | --- |
| 0 | mount | `a` |
| 1 | handler `add("B")` | `aB` |
| 2 | handler `add("C")` | `aBC` |
| 3 | resolve "C" "ok" | `aBC` |
| 4 | handler `add("D")` | `aBCD` |
| 5 | resolve "D" "ok" | `aBCD` |
| 6 | resolve "B" "ok" | `aCDB` |

At instant 3 the truth is `aC`, but B is still pending and the screen
keeps `aBC`. The next updater appends D to that preview. When B replies,
the shared hold commits the plain writes in reply order.

## Variant: another guess before settlement, then a fresh batch

| instant | action | frame |
| --- | --- | --- |
| 5 | handler `add("E")` | `aBCDE` |
| 6 | resolve "B" "ok" | `aBCDE` |
| 7 | resolve "E" "ok" | `aBCDE` |
| 8 | resolve "D" "ok" | `aCBED` |
| 9 | handler `add("F")` | `aCBEDF` |
| 10 | resolve "F" "ok" | `aCBEDF` |
