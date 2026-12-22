# S-module-7 — layout routes: a route's children render inside its component

Rules: MO-11g, MO-11f, MO-11a, MO-11c, RG-7b, R-f-5, CN-3d, E-10.

## Modules

```rx
-- module: ./router.d.rx
// beside ./router.js, which re-exports @solidjs/router (MO-10c); its `children` render inside its `component` (MO-11g)
export type RouteDefinition = { path?: string; component?: Component; children?: RouteDefinition[] inside component }
export pure fn createRouter(config: { routes: RouteDefinition[] }): Component fails()
```

```rx
-- module: ./bare.d.rx
// the same router, declared without `fails(…)`
export type RouteDefinition = { path?: string; component?: Component; children?: RouteDefinition[] inside component }
export pure fn createRouter(config: { routes: RouteDefinition[] }): Component
```

```rx
-- module: ./theme.rx
export context theme: string
export component Swatch() {
  <i>{use theme}</i>
}
```

The declaration says where the router renders a route's `children`: inside
that route's `component`, as its `props.children` (MO-11g). `./router.js`
says its router throws nothing itself (`fails()`); `./bare.js` says nothing,
so its router can fail with `Error`, as a JS component can (MO-11a).

## Program

```rx
import pure { fetch } from "./prelude"
import { createRouter } from "./router.js"
import { theme, Swatch } from "./theme.rx"

source wide = true
component Layout(props) {
  provide theme = "dark"
  <nav><a href="/">Home</a> <a href="/people/1">Ann</a></nav>
  errored fallback(e) { <p>this page failed</p> } {
    loading fallback { <p>loading…</p> } {
      <main>{props.children}</main>
    }
  }
}
component Wide(props) { <section class="wide">{props.children}</section> }
component Narrow(props) { <section>{props.children}</section> }
component Person() {
  name = await fetch("person")
  <h1>{name}</h1>
}
component About() { <p>about</p> }
Router = createRouter({ routes: [
  { path: "/", component: Layout, children: [
    { path: "/", component: Swatch },
    { path: "/people", children: [{ path: "/:id", component: Person }] }] },
  { path: "/about", component: peek(wide) ? Wide : Narrow, children: [{ path: "/", component: About }] }] })

export default component App() {
  errored fallback(e) { <p>failed</p> } {
    <Router />
  }
}
```

Accepted. `Swatch` and `Person` are checked as applied inside `Layout`
(MO-11g): `Swatch` reads the `theme` that `Layout` provides (RG-7b), and
`Person`'s `Error` and first load are taken by `Layout`'s `errored` and
`loading` (R-f-5, CN-3d). `/people` has no `component`, so its children
belong to `Layout`, the nearest route above that has one. `About` is checked
inside both `Wide` and `Narrow`, and needs nothing from either. `wide` is
read once, when the table is built (`peek`, E-10).

## Rejected variants

```rx
-- reject: CONTEXT_NOT_FOUND
import { createRouter } from "./router.js"
import { theme, Swatch } from "./theme.rx"
source wide = true
component Layout(props) {
  provide theme = "dark"
  <main>{props.children}</main>
}
component Plain(props) { <div>{props.children}</div> }
Router = createRouter({ routes: [{ path: "/", component: peek(wide) ? Layout : Plain, children: [{ path: "/", component: Swatch }] }] })
export default component App() {
  errored fallback(e) { <p>failed</p> } { <Router /> }
}
```

Either side of a `? :` may render, so each is checked: under `Plain`,
nothing provides `theme` (MO-11g). A context with a default would pass.

```rx
-- reject: UNHANDLED_FAILURE
import pure { fetch } from "./prelude"
import { createRouter } from "./router.js"
source signedIn = false
component Layout(props) {
  errored fallback(e) { <p>this page failed</p> } { <main>{props.children}</main> }
}
component Person() {
  name = await fetch("person")
  <h1>{name}</h1>
}
component Login() {
  name = await fetch("login")
  <h1>{name}</h1>
}
Router = createRouter({ routes: peek(signedIn) ? [{ path: "/", component: Layout, children: [{ path: "/", component: Person }] }] : [{ path: "/", component: Login }] })
export default component App() {
  errored fallback(e: Missing) { <p>missing</p> } { <Router /> }
}
error Missing
```

A route table chosen by a `? :` is checked on both sides: `Person` fails
inside `Layout`'s `errored`, but `Login`'s `Error` escapes to the top, where
only `Missing` is taken.

```rx
-- reject: UNHANDLED_FAILURE
import { createRouter } from "./bare.js"
component Home() { <h1>Home</h1> }
Router = createRouter({ routes: [{ path: "/", component: Home }] })
export default component App() {
  <Router />
}
```

A router whose declaration says no `fails(…)` can fail with `Error`, as a
JS component can (MO-11a, MO-11f): one `errored` at the top of the app takes
it.

```rx
-- reject: UNHANDLED_FAILURE
import pure { fetch } from "./prelude"
import { createRouter } from "./router.js"
component Layout(props) {
  <main>{props.children}</main>
}
component Person() {
  name = await fetch("person")
  <h1>{name}</h1>
}
Router = createRouter({ routes: [{ path: "/", component: Layout, children: [{ path: "/", component: Person }] }] })
export default component App() {
  errored fallback(e: Missing) { <p>missing</p> } { <Router /> }
}
error Missing
```

A layout that shows no `errored` passes its routes' failures up, to
whatever is above `<Router />`.
