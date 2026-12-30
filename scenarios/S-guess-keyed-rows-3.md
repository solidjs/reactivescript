# S-guess-keyed-rows-3 — guesses that change which rows a keyed list has hold together

Rules exercised: H-11, ST-4a, AC-3.

## Program

```rx
export default component App() {
  rows key id = await fetch("r")
  action add(k: string, id: number) {
    try {
      guess rows := rs => [...rs, { id: id, t: k }]
      await fetch(k)
    } catch (e) { }
  }
  action del(k: string, id: number) {
    try {
      guess rows := rs => rs.filter(x => x.id != id)
      await fetch(k)
    } catch (e) { }
  }
  errored fallback(e) { <p>error</p> } {
    loading fallback { <p>loading</p> } {
      <ul>{for r in rows { <li>{r.id}{r.t}</li> }}</ul>
    }
  }
}
```

A whole-list guess on a keyed list guesses only the rows and fields it changes (S-guess-keyed-rows-2), but which rows
the list has is one slot: two actions whose guesses both add, remove or replace rows hold together (H-11), as in
Solid. Declining the add changes nothing on screen until the delete's action ends too; two adds, or two deletes, do
the same.

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "r" [{"id":1,"t":"a"},{"id":2,"t":"a"}] | `1a2a` |
| 2 | handler `add("x", 3)` | `1a2a3x` |
| 3 | handler `del("y", 1)` | `2a3x` |
| 4 | reject "x" "no" | `2a3x` |
| 5 | reject "y" "no" | `1a2a` |
