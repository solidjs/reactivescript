# S-region-9 — component props: a component passed to an .rx component, applied where it renders

Rules exercised: RG-4e, RG-4c, RG-7b, R-f-5, MO-3.

## Program

```rx
import pure { fetch } from "./prelude"
context tone: string

component Star() { <i>*{use tone}</i> }
component Dot() { <i>o{use tone}</i> }
component Note() {
  text = await fetch("note")
  <i>{text}</i>
}
component Button(props: { icon: Component; label: string }) {
  provide tone = "!"
  errored fallback(e) { <b>failed</b> } {
    <button><props.icon /> {props.label}</button>
  }
}
component Card({ icon: Icon, title }: { icon: Component; title: string }) {
  provide tone = "+"
  <div><Icon /> {title}</div>
}
component Panel(props: { icon: Component }) {
  <section><Button icon={props.icon} label="panel" /></section>
}
export default component App() {
  source starred := true
  loading fallback { <p>loading</p> } {
    <Button icon={starred ? Star : Dot} label="go" />
    <Card icon={Star} title="card" />
    <Panel icon={Note} />
  }
}
```

## Frames

| instant | action                        | frame                                    |
| ------- | ----------------------------- | ---------------------------------------- |
| 0       | mount                         | `loading`                                |
| 1       | resolve "note" "hi"           | `*! go*+ cardhi panel`                   |
| 2       | handler `starred := false`    | `o! go*+ cardhi panel`                   |

`Button` applies the component it is given where it reads `props.icon`
(RG-4e), so `Star` reads the `tone` that `Button` provides there, and
`Card`'s reads `Card`'s, though `<App>` names both. A
`? :` passes either component: both are checked, and the applied one
follows `starred` (instant 2). `Panel` passes its own component prop on, and
`Note`'s fetch is held by the `loading` above `<App>`'s applications: what
`Note` lets out is checked where `Button` applies it, inside `Button`'s
`errored` (R-f-5).

## Rejected variants

```rx
-- reject: UNHANDLED_FAILURE
import pure { fetch } from "./prelude"
component Note() {
  text = await fetch("note")
  <i>{text}</i>
}
component Card(props: { icon: Component }) { <div><props.icon /></div> }
export default component App() {
  errored fallback(e) { <p>failed</p> } { <p>top</p> }
  <Card icon={Note} />
}
```

What a component value lets out is checked where the receiver applies it:
nothing above `<props.icon />` in `Card`, or above `<Card>`, discharges
`Note`'s `Error`.

```rx
-- reject: CONTEXT_NOT_FOUND
context tone: string
component Star() { <i>*{use tone}</i> }
component Card(props: { icon: Component }) { <div><props.icon /></div> }
component Button(props: { icon: Component }) {
  provide tone = "!"
  <button>{props.icon ? "x" : "y"}</button>
}
export default component App() {
  <Card icon={Star} />
}
```

The provision a component value finds is the receiver's, where it applies
the value: `Card` provides no `tone`. (`Button` also reads `props.icon` as a
value, which is refused on its own.)

```rx
-- reject: COMPONENT_AS_VALUE
component Star() { <i>*</i> }
component Card(props: { icon: Component }) { <p>{props.icon}</p> }
export default component App() {
  <Card icon={Star} />
}
```

A component prop is applied, `<props.icon />`, or passed on to another
`Component` prop; read as a value it would show a function.

```rx
-- reject: UNKNOWN_COMPONENT
component Star() { <i>*</i> }
component Card(props: { icon }) { <p><props.icon /></p> }
export default component App() {
  <Card icon={Star} />
}
```

A prop is applied only when the props' type declares it `Component`
(RG-4e): `{ icon: Component }`.

```rx
-- reject: COMPONENT_AS_VALUE
component Star() { <i>*</i> }
component Card(props: { label: string }) { <p>{props.label}</p> }
export default component App() {
  <Card label={Star} />
}
```

A component is a value only for a prop declared `Component` (RG-4e,
MO-11c).
