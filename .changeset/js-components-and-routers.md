---
"@reactivescript/compiler": minor
---

New: an `.rx` app can use components that live in JS, `@solidjs/router` among them. A JS module's `.d.rx` may declare
`export component X(props: { … })`, and a fn whose result is `Component` is a factory: `Router = createRouter({ routes })`
is applied as `<Router />`, and a route names its page as a `component` value (MO-11).
