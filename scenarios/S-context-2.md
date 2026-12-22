# S-context-2 — a component's provide is its own: a sibling does not see it

Rules exercised: RG-7b.

## Program

```rx
context tone: string = "-"

component Star() { <i>*{use tone}</i> }
component Loud() {
  provide tone = "!"
  <b><Star /></b>
}
export default component App() {
  <div><Loud /><Star /></div>
  <p><Loud /></p>
  <Star />
}
```

## Frames

| instant | action | frame          |
| ------- | ------ | -------------- |
| 0       | mount  | `*!*-*!*-`     |

`Loud`'s provision covers `Loud`'s own view (RG-7b): the `Star` beside it,
in the same element or after it, reads the default.
