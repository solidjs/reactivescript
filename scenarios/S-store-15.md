# S-store-15 — a keyed refresh redraws a list read through an array method

Rules exercised: ST-4a, ST-5b, E-3.

A keyed answer reconciles the rows it keeps in place (ST-4a). A view of the list read through an array method
(`rows.map(…)`) depends on the list and on each row it read; when the answer lands, the kept row changes while the
list's own value is still being worked out, so the view is both stale and due. It re-runs either way: `5/1`, not
the old `9,2` beside the new length (#158 review).

## Program

```rx
export default component App() {
  source rows key t = await fetch("l")
  action again() { refresh rows }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}/{rows.length}</p> } }
}
```

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"t":"a","n":1},{"t":"b","n":2}] | `1,2/2` |
| 2 | handler `again()` | `1,2/2` |
| 3 | resolve "l" [{"t":"b","n":5}] | `5/1` |

## Variant: the list read alone

```rx
export default component App() {
  source rows key t = await fetch("l")
  action again() { refresh rows }
  errored fallback(e) { <p>err {e.message}</p> } { loading fallback { <p>w</p> } { <p>{rows.map(r => r.n).join(",")}</p> } }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `w` |
| 1 | resolve "l" [{"t":"a","n":1},{"t":"b","n":2}] | `1,2` |
| 2 | handler `again()` | `1,2` |
| 3 | resolve "l" [{"t":"b","n":5}, {"t":"c","n":6}] | `5,6` |
