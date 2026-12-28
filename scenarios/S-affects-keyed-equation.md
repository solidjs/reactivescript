# S-affects-keyed-equation — `affects` on a keyed equation over an answer

Rules exercised: AC-5, AC-4, ST-4.

## Program

```rx
export default component App() {
  source tick := 0
  rows key id = await fetch("r" + str(tick))
  action reload() {
    try {
      affects rows
      await fetch("go")
      refresh rows
    } catch (e) { }
  }
  errored fallback(e) { <p>error</p> } {
    loading fallback { <p>loading</p> } {
      <p>{for r in rows { <i>{r.id}</i> }}{pending? rows ? " reloading" : ""}</p>
    }
  }
}
```

A keyed equation lowers to a projection over the answer. A reload declares the whole list (`affects rows`), waits on
another call and asks again (`refresh rows`, AC-4), so `pending? rows` is true from the click (AC-5).

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `loading` |
| 1 | resolve "r0" [{"id":1},{"id":2}] | `12` |
| 2 | handler `reload()` | `12 reloading` |

The compiled runtime handed `affects` the keyed equation's accessor, a wrapper around the projection (as #50 did for a
keyed source). Solid's dev build refused it (`INVALID_AFFECTS_TARGET`) and its production build ignored it, so
`pending? rows` stayed false through the reload.
