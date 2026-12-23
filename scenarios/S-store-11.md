# S-store-11 — comparing a list to null reads the list, so it waits for the answer

Rules exercised: ST-5, V-1, H-2.

## Program

```rx
export default component App() {
  source rows key id = await fetch("l")
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{rows == null ? "none" : "ready"}</p> }}
  }
}
```

`rows` is a store, so the name alone is the same object before and after the answer. `rows == null` is still a read of
`rows`: it waits for the answer, and a failed question fails it.

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [{"id":1,"title":"A"}] | `ready` |

## Variant: the question fails

| instant | action | frame |
| ------- | ------ | ----- |
| 1 | reject "l" "boom" | `boom` |

## Variant: != , and null first

```rx
export default component App() {
  source rows key id = await fetch("l")
  action ren() { try { guess rows[0].title := "x"; await fetch("save"); refresh rows } catch (e) {} }
  errored fallback(e) { <p>{e.message}</p> } {
    {loading fallback { <p>loading</p> } { <p>{null != rows ? "ready" : "none"}</p> }}
  }
}
```

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "l" [] | `ready` |

Found by the timing fuzzer: an app disabled its "add label" button with `disabled={labels == null}` inside `loading`.
The compiled runtime compared the store object without reading it, so the button was there, enabled, before the labels
were, and its handler threw `NotReadyError`.
