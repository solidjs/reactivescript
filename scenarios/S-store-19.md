# S-store-19 — a key that reads the written source is found at the write

Rules exercised: W-7, AC-1k, AC-1, H-10, W-4. Found by Dev Agrawal's Clots
tracker (github.com/devagrawal09/clots): Take on #1, Move to top on #3 before
the reply, and the reply set the owner of #3.

## Program

```rx
export default component App() {
  source issues := { list: [{ id: 1, who: "" }, { id: 2, who: "" }, { id: 3, who: "" }] }
  action claim(id: number) {
    let owner = await fetch("own" + str(id)) catch (e) => "?"
    issues.list[indexOf(issues.list, i => i.id == id)].who := owner
  }
  action top(id: number) {
    issues.list := l => [...filter(l, i => i.id == id), ...filter(l, i => i.id != id)]
    let r = await fetch("top" + str(id)) catch (e) => "?"
  }
  <p>{if pending? issues.list { <i>moving</i> } else { for i in issues.list { <b>{str(i.id) + ":" + i.who + "/"}</b> } }}</p>
}
```

## Frames

| instant | action                | frame         |
| ------- | --------------------- | ------------- |
| 0       | mount                 | `1:/2:/3:/`   |
| 1       | handler `claim(1)`    | `1:/2:/3:/`   |
| 2       | handler `top(3)`      | `moving`      |
| 3       | resolve "own1" "sam"  | `moving`      |
| 4       | resolve "top3" "ok"   | `3:/1:sam/2:/` |

Instant 2: `top` moves #3 to the top and holds the move until its answer
(AC-1), so the committed list is still `1, 2, 3` while the held one is
`3, 1, 2`. Instant 3: `claim`'s answer writes into a list another change
holds, so its write joins that hold (D-8). Its reads see the committed
list (W-4, H-10), but its write lands on the held one. The key reads
`issues`, the source it writes, so it is found at the write, on the list the
write lands on (W-7): #1 is at 1 there, and `sam` goes to #1. Found on the
run's snapshot instead, #1 would be at 0, and the write would set the owner
of #3 (what Solid does when the index is computed before `setStore`, and
what compiled `.rx` did before W-7). Instant 4: the move's answer ends the
hold, and both writes show.

## Rejected variants

```rx
-- reject: STALE_INDEX
export default component App() {
  source issues := { list: [{ id: 1, who: "" }] }
  action claim(id: number) {
    let owner = await fetch("own" + str(id)) catch (e) => "?"
    let i = indexOf(issues.list, x => x.id == id)
    issues.list[i].who := owner
  }
  <p>{len(issues.list)}</p>
}
```

The index kept in `i` was found on `issues` as the run read it, the
committed list, and is used for a write after an `await`, which may land on
a list another change holds in a different order (AC-1k). Only a read
inside the brackets is taken at the write.

```rx
-- reject: STALE_INDEX
export default component App() {
  source issues := { list: [{ id: 1, who: "" }] }
  action claim(id: number) {
    let i = indexOf(issues.list, x => x.id == id)
    guess issues.list[i].who := "me"
    let owner = await fetch("own" + str(id)) catch (e) => "?"
    issues.list[i].who := owner
  }
  <p>{len(issues.list)}</p>
}
```

The same index found before the `await`: the guess may use it (it shows
now, over the list the screen shows), the write after the `await` may not.

```rx
-- reject: STALE_INDEX
export default component App() {
  source s := { list: [{ id: 1, w: "" }, { id: 2, w: "" }, { id: 3, w: "" }] }
  fn at(id: number) => s.list.findIndex(x => x.id == id)
  action own(id: number) {
    try { let r = await fetch("own"); s.list[at(id)].w := r } catch (e) {}
  }
  <p>{len(s.list)}</p>
}
```

The lookup moved into a `fn`: the key's own text no longer names `s`, so
nothing in it can be found at the write (W-7 moves only the key's own reads
of the source), and `at` reads `s` as the run read it. A `fn` the key calls
that reads the written source, directly or through the `fn`s it calls, is
`STALE_INDEX` too (AC-1k). Passing the list in, `at(s.list, id)`, puts the
read back in the key, where it is found at the write.

```rx
-- reject: STALE_INDEX
export default component App() {
  source s := { list: [{ id: 1, w: "" }] }
  fn at(id: number) => s.list.findIndex(x => x.id == id)
  fn find(id: number) => at(id)
  action own(id: number) {
    try { let r = await fetch("own"); s.list[find(id)].w := r } catch (e) {}
  }
  <p>{len(s.list)}</p>
}
```

Through another `fn`, the same.
