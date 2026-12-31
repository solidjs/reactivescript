# S-guess-keyed-rows-2 — two whole-list guesses on different rows hold apart

Rules exercised: H-11, ST-4a, AC-3.

## Program

```rx
export default component App() {
  rows key id = await fetch("r")
  action mark(k: string, id: number) {
    try {
      guess rows := rs => rs.map(x => x.id == id ? { ...x, t: k } : x)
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

On a keyed list a guess that replaces the whole list is reconciled by key (ST-4a), so it guesses only the rows and
fields it changes. Two actions whose whole-list guesses change different rows guess different slots, so their holds
stay apart (H-11): declining the first takes its row back at once, while the second's guess still shows.

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "r" [{"id":1,"t":"a"},{"id":2,"t":"a"}] | `1a2a` |
| 2 | handler `mark("x", 1)` | `1x2a` |
| 3 | handler `mark("y", 2)` | `1x2y` |
| 4 | reject "x" "no" | `1a2y` |
| 5 | reject "y" "no" | `1a2a` |

Before this was fixed, the compiled runtime assigned a whole guess to the list (ST-5's boxed store), so each guess
touched every row and the two actions held together: at instant 4 row 1 stayed `x` until "y" ended.
