# S-region-7b — unregistering a row the store has since changed

Rules: RG-7, ST-2d, W-6, EF (#129).

S-region-7's shape, with one more step: the form changes a field of a row
it holds (`rows[0].ok := false`, a path write into the store) before the
field that registered the row goes away. The field's cleanup removes the
row it added by its key (`x.id != r.id`, ST-2d): the record the field
passed in is not the row the store holds (a store never changes the object
it was given, and its row is a proxy over it), so removal by identity
(`x != r`) would remove nothing, changed or not.

## Program

```rx
type Row = { id: number; ok: boolean }
context fields: { add: (r: Row) => void; remove: (r: Row) => void }
component Form(props) {
  source rows := []
  action add(r) { rows := f => [...f, r] }
  action remove(r) { rows := f => filter(f, x => x.id != r.id) }
  provide fields = { add: add, remove: remove }
  valid = every(rows, f => f.ok)
  <div>{props.children} <p>{len(rows)} {valid ? "valid" : "invalid"}</p></div>
}
component Field(props) {
  reg = use fields
  effect (props.value) {
    let row = { id: props.id, ok: true }
    reg.add(row)
    () => { reg.remove(row) }
  }
  <i>{props.value}</i>
}

export default component App() {
  source show := true
  <Form>
    {if show { <Field id={1} value="a" /> }}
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
away; its cleanup removes the row with its key, a write of its own
(instant 4), so the form counts none.
