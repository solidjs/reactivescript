# S-guess-error-2 — of two saves that both fail, the newer one's message shows

Rules exercised: AC-3, AC-1, AC-7, H-2, W-6 (a functional write reads the
held value), R-9 (`latest` reads it too); 07 decision 18.

## Program

```rx
type Failure = { n: number, message: string }

export default component App() {
  source name := "Ann"
  source tries := 0
  source err: Failure := { n: 0, message: "" }
  action rename(to: string) {
    let n = latest tries + 1
    tries := n
    err := { n: 0, message: "" }
    guess err := { n: 0, message: "" }
    try {
      guess name := to
      let r = await fetch("save:" + to)
      name := r
    } catch (e) {
      err := last => last.n > n ? last : { n, message: e.message }
    }
  }

  <p>{name}{if err.message != "" { <b>({err.message})</b> }}</p>
}
```

## Frames

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 0       | mount                       | `Ann`         |
| 1       | handler `rename("Bob")`     | `Bob`         |
| 2       | handler `rename("Cat")`     | `Cat`         |
| 3       | reject "save:Cat" "taken"   | `Cat`         |
| 4       | reject "save:Bob" "offline" | `Ann(taken)`  |

Both actions write `err`, so they land together (H-2) and the last write is
what shows. With a plain `err := e.message` that is the failure that arrived
last, here the older save's `offline`. So the message carries the number of
its save, and an older save's failure doesn't replace a newer one's.

## Variant: they fail in the order they were made

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 3       | reject "save:Bob" "offline" | `Cat`         |
| 4       | reject "save:Cat" "taken"   | `Ann(taken)`  |

## Variant: the newer one succeeds, then the older one fails

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 3       | resolve "save:Cat" "Cat"    | `Cat`         |
| 4       | reject "save:Bob" "offline" | `Cat(offline)` |

## Variant: the newer one fails, then the older one succeeds

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 3       | reject "save:Cat" "taken"   | `Cat`         |
| 4       | resolve "save:Bob" "Bob"    | `Bob(taken)`  |

## Variant: a third save after both failures clears the message

| instant | action                      | frame         |
| ------- | --------------------------- | ------------- |
| 5       | handler `rename("Dee")`     | `Dee`         |
| 6       | reject "save:Dee" "full"    | `Ann(full)`   |
