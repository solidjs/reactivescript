# S-guess-error-1 — an action hides its old error with a guess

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
    err := ""
    guess err := ""
    try {
      let to = checked(n)
      guess name := to
      let r = await fetch("save:" + to)
      name := r
    } catch (e) {
      err := e.message
    }
  }

  <p>{name}{if err != "" { <b>({err})</b> }}</p>
}
```

The action guesses that it will work, so the old error goes at once (a
choice: see the variant without the guess). A guess
ends with its action, and what shows then is the last plain write: the clear
at the start, or the message in the catch.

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

## Variant: a later save fails, then an earlier one succeeds

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 1       | handler `rename("Bob")`     | `Bob`         |
| 2       | handler `rename("Cat")`     | `Cat`         |
| 3       | reject "save:Cat" "taken"   | `Cat`         |
| 4       | resolve "save:Bob" "Bob"    | `Bob(taken)`  |

The two actions write one source, so they land together (H-2). The clears are
written when the actions start, both before the message, so the message is the
last write. A clear after the `await` would be the last write instead, and the
user would not see that their last save failed. This covers one failure and
one success only: when both fail, the last to arrive shows (next variant).

## Variant: both saves fail, the later one first

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 1       | handler `rename("Bob")`     | `Bob`         |
| 2       | handler `rename("Cat")`     | `Cat`         |
| 3       | reject "save:Cat" "taken"   | `Cat`         |
| 4       | reject "save:Bob" "offline" | `Ann(offline)` |

Both messages are true; the last write is the one that shows.

## Variant: the body fails before its first `await`

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 1       | handler `rename("")`        | `Ann(empty)`  |

The guess and the catch's write are in one instant, and the action ends in
it, so the write is what shows. No second write is needed, unlike an
`onFlush` clear, which would run after the catch.

## Variant program: without the guess, the error stays until the answer

```rx
export default component App() {
  source name := "Ann"
  source err := ""
  action rename(n: string) {
    err := ""
    try {
      guess name := n
      let r = await fetch("save:" + n)
      name := r
    } catch (e) {
      err := e.message
    }
  }

  <p>{name}{if err != "" { <b>({err})</b> }}</p>
}
```

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 0       | mount                       | `Ann`         |
| 1       | handler `rename("Bob")`     | `Bob`         |
| 2       | reject "save:Bob" "taken"   | `Ann(taken)`  |
| 3       | handler `rename("Cat")`     | `Cat(taken)`  |
| 4       | resolve "save:Cat" "Cat"    | `Cat`         |

The writes are the same; only instant 3 differs. Solid's todos example does
this per row, so the retry button stays while the retry is out.
