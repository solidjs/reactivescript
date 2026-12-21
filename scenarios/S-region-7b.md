# S-region-7b — unregistering a row the store has since changed

Rules: RG-7, ST-2, W-6, EF (#129).

S-region-7's shape, with one more step: the form changes a field of a row
it holds (`rows[0].ok := false`, a path write into the store, ST-2) before
the field that registered the row goes away. The field's cleanup removes
the row it added by identity (`x != r`). A store keeps a row's identity
across a write into one of its fields (ST-2), so the changed row is still
the field's row and is removed.

## Program

```rx
type Row = { ok: boolean }
context fields: { add: (r: Row) => void; remove: (r: Row) => void }
component Form(props) {
  source rows := []
  action add(r) { rows := f => [...f, r] }
  action remove(r) { rows := f => filter(f, x => x != r) }
  provide fields = { add: add, remove: remove }
  valid = every(rows, f => f.ok)
  <div>{props.children} <p>{len(rows)} {valid ? "valid" : "invalid"}</p></div>
}
component Field(props) {
  reg = use fields
  effect (props.value) {
    let row = { ok: true }
    reg.add(row)
    () => { reg.remove(row) }
  }
  <i>{props.value}</i>
}

export default component App() {
  source show := true
  <Form>
    {if show { <Field value="a" /> }}
  </Form>
}
```

## Frames

| instant | action                       | frame       |
| ------- | ---------------------------- | ----------- |
| 0       | mount                         | `a 0 valid`   |
| 1       | (effect)                      | `a 1 valid`   |
| 2       | handler `rows[0].ok := false` | `a 1 invalid` |
| 3       | handler `show := false`       | `1 invalid`   |
| 4       | (effect)                      | `0 valid`     |

Instant 2 changes the registered row in place. Instant 3: the field goes
away; its cleanup removes `row`, a write of its own (instant 4). The
store's row is still that row (ST-2), so the form counts none. A copy made
by the write would leave `1 invalid` behind.

## Divergences (DV-24)

- oracle "Frames" instant 4: `1 invalid`

Solid 2.0.6 gives no public way to reach the record a store proxy wraps (solidjs/solid#5512): `$TARGET` answers
`undefined` since solidjs/solid#4906, so `==` through a store compares `snapshot(x)`, which is the source object only
while the row is unchanged. After `rows[0].ok := false` the snapshot is a copy, `x != row` holds for the changed row,
and the cleanup removes nothing. The interpreter shows the ruled frame.
