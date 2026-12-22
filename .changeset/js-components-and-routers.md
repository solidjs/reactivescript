---
"@reactivescript/compiler": minor
---

New: an `.rx` app can use components that live in JS, `@solidjs/router` among them. A JS module's `.d.rx` may declare
`export component X(props: { … })`, and a fn whose result is `Component` is a factory: `Router = createRouter({ routes })`
is applied as `<Router />`, and a route names its page as a `component` value (MO-11). With
`children?: RouteDefinition[] inside component` in the declaration, a layout route's `provide`, `errored` and `loading`
count for the routes inside it, and `? :` in the route table is checked both ways (MO-11g). A JS component, or a
factory's, can fail with `Error` unless its declaration says `fails(…)`; `fails()` says it never does.
