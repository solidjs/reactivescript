# S-action-held-answers — an action owns the answers it holds

Rules exercised: AC-1i, AC-1, R-f-4, AC-7 (#126).

## Program

```rx
export default component App() {
  source answer := "-"
  action run() {
    let a = fetch("A")
    let b = fetch("B")
    let left = await a catch (e) => "A failed"
    if (left == "A failed") {
      answer := left
      return
    }
    let right = await b catch (e) => "B failed"
    answer := left + "/" + right
  }
  <p>{answer}</p>
}
```

`run` asks two questions at once and awaits them one after the other, so it
can use A's answer as soon as it lands. B is held: bound once and used only
by `await b`. A rejection of B that lands while the body waits on A is the
body's to catch at `await b`, not a global unhandled rejection: the action
observes B where it binds it (AC-1i), and the frames are the same in either
reply order.

## Frames

| instant | action                    | frame         | effect |
| ------- | ------------------------- | ------------- | ------ |
| 0       | mount                     | `-`           | —      |
| 1       | handler `run()`           | `-`           | —      |
| 2       | reject "B" "declined"     | `-`           | —      |
| 3       | resolve "A" "ok"          | `ok/B failed` | —      |

B rejects first, while the body waits on A (instant 2). Nothing is
reported: `await b catch …` consumes the rejection at instant 3.

## Variant: A answers first

| instant | action                    | frame         | effect |
| ------- | ------------------------- | ------------- | ------ |
| 2       | resolve "A" "ok"          | `-`           | —      |
| 3       | reject "B" "declined"     | `ok/B failed` | —      |

## Variant: the body leaves before it awaits B, which has already failed

| instant | action                    | frame      | effect                  |
| ------- | ------------------------- | ---------- | ----------------------- |
| 2       | reject "B" "declined"     | `-`        | —                       |
| 3       | reject "A" "down"         | `A failed` | reportError(declined)   |

A fails, so the body returns without consuming B. B's failure was held for
the `await` that never came, so the action's end reports it (`reportError`):
an abandoned failure stays diagnosable.

## Variant: the body leaves first, and B fails later

| instant | action                    | frame      | effect                  |
| ------- | ------------------------- | ---------- | ----------------------- |
| 2       | reject "A" "down"         | `A failed` | —                       |
| 3       | reject "B" "declined"     | `A failed` | reportError(declined)   |

B is still pending when the body ends; its later rejection is reported when
it lands.

## Variant: sibling branches reuse the same local name

```rx
export default component App() {
  source answer := "-"
  action run(left) {
    if (left) {
      let b = fetch("B")
      let a = await fetch("A") catch (e) => ""
      if (a == "") { return }
      let r = await b catch (e) => "caught"
      answer := r
    } else {
      let b = fetch("D")
      let c = await fetch("C") catch (e) => ""
      let r = await b catch (e) => "caught"
      answer := r
    }
  }
  <p>{answer}</p>
}
```

| instant | action | frame | effect |
| ------- | ------ | ----- | ------ |
| 0 | mount | `-` | — |
| 1 | handler `run(true)` | `-` | — |
| 2 | reject "B" "declined" | `-` | — |
| 3 | reject "A" "down" | `-` | reportError(declined) |
| 4 | handler `run(false)` | `-` | — |
| 5 | reject "D" "declined" | `-` | — |
| 6 | resolve "C" "ok" | `caught` | — |

The first branch leaves before awaiting its own `b`, so the action reports
the abandoned rejection. The second branch consumes its own rejection.
Renaming either local leaves both outcomes unchanged.
