# S-infer-10 — a called action reads what it is passed, not what the run wrote

Rules: AC-1d, AC-1, W-4.

## Program

```rx
export default component App() {
  source count := 0
  source seen := 0
  action record(n: number) { seen := n }
  action save() {
    let n = 1
    count := n
    let r = await fetch("save") catch (e) => ""
    record(n)
  }
  <button onClick={() => { save() }}>{count}:{seen}</button>
}
```

`record` runs in `save`'s change (AC-1). Reading `count` there would see the committed `0`, not the write, so the
checker refuses it (S-infer-5, #116). Passing the value as an argument is accepted: both writes land together when
`save` settles.

## Frames

| instant | action              | frame |
| ------- | ------------------- | ----- |
| 0       | mount               | `0:0` |
| 1       | handler `save()`    | `0:0` |
| 2       | resolve "save" "ok" | `1:1` |
