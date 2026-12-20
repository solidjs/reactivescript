# S-store-10 — a functional write may change its draft in place

Rules exercised: W-6, W-1a, ST-2a.

## Program

```rx
export default component App() {
  source store := { users: [1] }
  <main>
    <button onClick={() => { store.users := us => { us.push(2) } }}>add</button>
    <p>{len(store.users)}:{store.users[len(store.users) - 1]}</p>
  </main>
}
```

A functional write's parameter is a draft of the slot, as in Solid's store setter (`setStore(d => { d.users.push(2) })`):
the function may change it in place and return nothing, and the changed draft is written (W-6). The write is still
explicit: a bare `store.users.push(2)` is `MUTATING_METHOD` (W-1a, S-check-1). A function that returns a value writes
that value, as before.

## Frames

| instant | action                                      | frame   |
| ------- | ------------------------------------------- | ------- |
| 0       | mount                                       | `add1:1` |
| 1       | handler `store.users := us => { us.push(2) }` | `add2:2` |
| 2       | handler `store := s => { s.users.pop() }`   | `add1:1` |
| 3       | handler `store.users := us => [...us, 3]`   | `add2:3` |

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

| instant | action                                          | frame     |
| ------- | ----------------------------------------------- | --------- |
| 0       | mount                                           | `loading` |
| 1       | resolve cart { items: [1] }                     | `1`       |
| 2       | handler `cart.items := items => { items.push(2) }` | `2`    |
