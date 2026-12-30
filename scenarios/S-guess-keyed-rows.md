# S-guess-keyed-rows — a whole-list guess on a keyed equation keeps its rows

Rules exercised: ST-4a, RG-2b, AC-3.

## Program

```rx
export default component App() {
  rows key id = await fetch("r")
  action mark() {
    try {
      guess rows := rs => rs.map(x => x.id == 1 ? { ...x, t: "b" } : x)
      await fetch("go")
    } catch (e) { }
  }
  errored fallback(e) { <p>error</p> } {
    loading fallback { <p>loading</p> } {
      <ul>{for r in rows {
        source first := r.t
        <li>{r.id}{r.t}:{first}</li>
      }}</ul>
    }
  }
}
```

A keyed equation reconciles by key (ST-4a), and so does a guess that replaces the whole list: a row whose key stays
keeps its object, so its region lives on (RG-2b). `first` is the row's own source, set once when its region is made,
so it shows whether the region is still the one made at the answer.

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "r" [{"id":1,"t":"a"},{"id":2,"t":"a"}] | `1a:a2a:a` |
| 2 | handler `mark()` | `1b:a2a:a` |
| 3 | reject "go" "no" | `1a:a2a:a` |

The compiled runtime laid a whole guess on a boxed store (ST-5) by assigning the list, so every row became a new
object and its region was made again: `1b:b` at instant 2, and the declined guess made it once more. An app keeping
a row's error or input in the row's region lost it.


## Variant program: two actions guess the whole list, each changing a different row

```rx
export default component App() {
  rows key id = await fetch("r")
  source n := 0
  action mark(k, id, v) {
    try {
      guess rows := rs => rs.map(x => x.id == id ? { ...x, t: "g" } : x)
      await fetch(k)
    } catch (e) { }
    n := v
  }
  errored fallback(e) { <p>error</p> } {
    loading fallback { <p>loading</p> } {
      <ul>{for r in rows { <li>{r.id}{r.t}</li> }}</ul>
      <b>{n}</b>
    }
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "r" [{"id":1,"t":"a"},{"id":2,"t":"a"}] | `1a2a0` |
| 2 | handler `mark("x", 1, 1)` | `1g2a0` |
| 3 | handler `mark("y", 2, 2)` | `1g2g0` |
| 4 | reject "x" "no" | `1a2g1` |
| 5 | reject "y" "no" | `1a2a2` |

Each guess replaces the list but changes one row, and a keyed list takes a whole write row by row (ST-4a): the two marks
are guesses on different rows, so they hold apart (H-11). The first is declined at instant 4 and its row goes back
at once, while the second's row keeps its guess.
