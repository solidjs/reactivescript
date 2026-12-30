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
