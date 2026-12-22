# S-region-10 — optional component props: tested for presence, absent ones render nothing

Rules exercised: RG-4e, R-f-5, CN-3d.

## Program

```rx
import pure { fetch } from "./prelude"
component Star() { <i>*</i> }
component Note() {
  text = await fetch("note")
  <i>{text}</i>
}
component Badge(props: { icon?: Component; label: string }) {
  <p>{if props.icon { errored fallback(e) { <b>failed</b> } { <span><props.icon /></span> } }}{props.label}</p>
}
component Plain(props: { icon?: Component }) {
  <p>[<props.icon />]</p>
}
component Mark({ icon: Icon }: { icon?: Component }) {
  <p>{!Icon ? "n" : "y"}<Icon /></p>
}
export default component App() {
  source starred := true
  loading fallback { <p>loading</p> } {
    <Badge label="a" />
    <Badge icon={starred ? Star : Note} label="b" />
    <Plain />
    <Plain icon={Star} />
    <Mark />
    <Mark icon={Star} />
  }
}
```

## Frames

| instant | action                        | frame                                    |
| ------- | ----------------------------- | ---------------------------------------- |
| 0       | mount                         | `a*b[][*]ny*`                            |
| 1       | handler `starred := false`    | `a*b[][*]ny*`                            |
| 2       | resolve "note" "hi"           | `ahib[][*]ny*`                           |

An optional `Component` prop may be tested for presence (`if props.icon`,
`!Icon`, `props.icon != null`, RG-4e): the test reads only whether one was passed, so it
applies nothing, and what `Note` lets out is checked inside `Badge`'s
`errored`, where it is applied, not at the test. An absent one applied,
`<props.icon />`, renders nothing (`Plain`, `Mark`).

## Rejected variants

```rx
-- reject: COMPONENT_AS_VALUE
component Star() { <i>*</i> }
component Badge(props: { icon?: Component }) {
  <p>{if props.icon == Star { <props.icon /> }}</p>
}
export default component App() {
  <Badge icon={Star} />
}
```

A condition may test only whether the prop was passed (`props.icon`,
`!props.icon`, `props.icon != null`); comparing it with a component reads
it as a value.
