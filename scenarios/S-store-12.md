# S-store-12 — testing a store whole reads it, so it waits for the answer

Rules exercised: ST-5, V-1, H-2.

## Program

```rx
export default component App() {
  source rows key id = await fetch("l")
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{!rows ? "none" : "ready"}</p> }}
  }
}
```

`rows` is a store (a guess writes one of its paths), so the name alone is the same object before and after the answer.
Testing it whole, `!rows`, `rows ? … : …`, `rows && …`, `rows || …`, `rows ?? …` or `if rows`, is still a read of
`rows`, and so is a test of anything that may hand it through (`on && rows`, `on ? rows : null`): it waits for the answer, and a failed question fails it (S-store-11 is the same for `== null`).

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: the question fails

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | reject "l" "boom" | `boom` |

## Variant: `rows ? … : …`

```rx
export default component App() {
  source rows key id = await fetch("l")
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{rows ? "ready" : "none"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: `rows && …`

```rx
export default component App() {
  source rows key id = await fetch("l")
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{rows && "ready"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: `rows || …`

```rx
export default component App() {
  source rows key id = await fetch("l")
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{(rows || "none") == "none" ? "none" : "ready"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: `rows ?? …`

```rx
export default component App() {
  source rows key id = await fetch("l")
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{(rows ?? "none") == "none" ? "none" : "ready"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: `if rows` in markup

```rx
export default component App() {
  source rows key id = await fetch("l")
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { {if rows { <p>ready</p> } else { <p>none</p> }} }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: in an equation

```rx
export default component App() {
  source rows key id = await fetch("l")
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  empty = !rows
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{empty ? "none" : "ready"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: `on && rows ? …`

```rx
export default component App() {
  source rows key id = await fetch("l")
  source on := true
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{on && rows ? "ready" : "none"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: `on && rows ? …`, the question fails

```rx
export default component App() {
  source rows key id = await fetch("l")
  source on := true
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{on && rows ? "ready" : "none"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | reject "l" "boom" | `boom` |

## Variant: `!(on && rows)`

```rx
export default component App() {
  source rows key id = await fetch("l")
  source on := true
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{!(on && rows) ? "none" : "ready"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: `!(on && rows)`, the question fails

```rx
export default component App() {
  source rows key id = await fetch("l")
  source on := true
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{!(on && rows) ? "none" : "ready"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | reject "l" "boom" | `boom` |

## Variant: `(on ? rows : null) ? …`

```rx
export default component App() {
  source rows key id = await fetch("l")
  source on := true
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{(on ? rows : null) ? "ready" : "none"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: `(on ? rows : null) ? …`, the question fails

```rx
export default component App() {
  source rows key id = await fetch("l")
  source on := true
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{(on ? rows : null) ? "ready" : "none"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | reject "l" "boom" | `boom` |

## Variant: `if on && rows` in markup

```rx
export default component App() {
  source rows key id = await fetch("l")
  source on := true
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { {if on && rows { <p>ready</p> } else { <p>none</p> }} }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: `if on && rows` in markup, the question fails

```rx
export default component App() {
  source rows key id = await fetch("l")
  source on := true
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { {if on && rows { <p>ready</p> } else { <p>none</p> }} }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | reject "l" "boom" | `boom` |

## Variant: `rows ? … : …`, the question fails

```rx
export default component App() {
  source rows key id = await fetch("l")
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{rows ? "ready" : "none"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | reject "l" "boom" | `boom` |

A handler that tests a store whole does not start waiting: the test reads it only where something observes it.
