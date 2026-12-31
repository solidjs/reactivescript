# S-store-18 — a guess on one field of a keyed row lets a write to another field show

Rules exercised: AC-3, ST-4a, H-2.

A guess covers the paths it guesses (AC-3). `guess rows[0].v := 9` holds `v` of that row until `save` settles, and
nothing else: a write to the source's `tags` in a later handler is not part of that action and shows at once, through
the keyed equation (ST-4a). The list inside the row grows or shrinks in place, so its length changes with it.

## Program

```rx
export default component App() {
  source a := [{ id: 1, v: 1, tags: ["x"] }, { id: 2, v: 2, tags: ["y"] }]
  rows key id = a.filter(r => r.v > 0)
  action save() { try { guess rows[0].v := 9; await fetch("s") } catch (e) {} }
  <ul>{for r in rows { <li>{r.v}:{r.tags.length}</li> }}</ul>
}
```

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `1:12:1` |
| 1 | handler `save()` | `9:12:1` |
| 2 | handler `a[0].tags := t => [...t, "z"]` | `9:22:1` |
| 3 | resolve "s" 1 | `1:22:1` |

## Variant: the list shrinks, and the guess is declined

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `1:12:1` |
| 1 | handler `save()` | `9:12:1` |
| 2 | handler `a[0].tags := t => t.filter(x => x != "x")` | `9:02:1` |
| 3 | reject "s" "no" | `1:02:1` |

## Variant: no guess

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `1:12:1` |
| 1 | handler `a[0].tags := t => [...t, "z"]` | `1:22:1` |
| 2 | handler `a[1].tags := t => [...t, "w", "q"]` | `1:22:3` |
