# S-guess-error-1 — an action clears its old error with a guess

Rules exercised: AC-3 (guess over a `:=` source), AC-1, AC-7, H-7, R-f-6;
07 decision 18. The guide's action shape (`guide/async.md` §3).

## Program

```rx
error Empty() => "empty"
fn checked(n: string): string => n == "" ? throw Empty() : n

export default component App() {
  source name := "Ann"
  source err := ""
  action rename(n: string) {
    guess err := ""
    try {
      let to = checked(n)
      guess name := to
      let r = await fetch("save:" + to)
      name := r
      err := ""
    } catch (e) {
      err := e.message
    }
  }

  <p>{name}{if err != "" { <b>({err})</b> }}</p>
}
```

The action guesses that it will work, so the old error goes at once. A guess
ends with its action, and what shows then is the last plain write, so each
path writes one: `""` after the `await`, the message in the catch.

## Frames

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 0       | mount                       | `Ann`         |
| 1       | handler `rename("Bob")`     | `Bob`         |
| 2       | reject "save:Bob" "taken"   | `Ann(taken)`  |
| 3       | handler `rename("Cat")`     | `Cat`         |
| 4       | resolve "save:Cat" "Cat"    | `Cat`         |

Instant 2: the revert and the message are one frame (AC-7). Instant 3: the
guess clears the message while the save is out. Instant 4: the plain
`err := ""` is the truth, so the message does not come back.

## Variant: the body fails before its first `await`

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 1       | handler `rename("")`        | `Ann(empty)`  |

The guess and the catch's write are in one instant, and the action ends in
it, so the write is what shows. No second write is needed, unlike an
`onFlush` clear, which would run after the catch.
