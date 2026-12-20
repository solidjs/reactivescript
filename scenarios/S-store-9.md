# S-store-9 — a functional write to a store path applies the function

Rules exercised: W-6, ST-1, ST-5, AC-3.

## Program

```rx
export default component App() {
  source cart := { items: [1] }
  <main>
    <button onClick={() => { cart.items := items => [...items, 2] }}>add</button>
    <p>{len(cart.items)}</p>
  </main>
}
```

A functional write to a path applies the function to the path's value (W-6), as a functional write to the whole
source does: each click appends to `cart.items` as it stands.

## Frames

| instant | action                                          | frame  |
| ------- | ----------------------------------------------- | ------ |
| 0       | mount                                           | `add1` |
| 1       | handler `cart.items := items => [...items, 2]`  | `add2` |
| 2       | handler `cart.items := items => [...items, 2]`  | `add3` |

## Variant: a path of an answer

```rx
export default component App() {
  source cart = await fetch("cart")

  errored fallback(e) { <p>error: {e.message}</p> } {
    {loading fallback { <p>loading</p> } {
      <p>{len(cart.items)}</p>
    }}
  }
}
```

| instant | action                                         | frame     |
| ------- | ---------------------------------------------- | --------- |
| 0       | mount                                          | `loading` |
| 1       | resolve cart { items: [1] }                    | `1`       |
| 2       | handler `cart.items := items => [...items, 2]` | `2`       |

## Variant: a path of an answer that is also guessed

```rx
export default component App() {
  source todos key id = await fetch("todos")
  action toggle(i) {
    try { guess todos[i].done := true; await fetch("save") } catch {}
  }

  errored fallback(e) { <p>error: {e.message}</p> } {
    {loading fallback { <p>loading</p> } {
      <ul>{for t in todos { <li>{t.title}{t.done ? "+" : "-"}</li> }}</ul>
    }}
  }
}
```

`toggle` is never called. Its `guess` is what puts an optimistic layer over `todos` (AC-3), so the plain write below
goes to the truth under that layer.

| instant | action                                    | frame     |
| ------- | ----------------------------------------- | --------- |
| 0       | mount                                     | `loading` |
| 1       | resolve todos [{ id: 1, title: "A", done: false }] | `A-` |
| 2       | handler `todos[0].title := t => t + "!"`  | `A!-`     |
