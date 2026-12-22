---
"@reactivescript/compiler": minor
"@reactivescript/runtime": minor
---

New: an `.rx` component can take a component as a prop. Declare it `Component` (`props: { icon: Component }`), pass
one (`<Button icon={Star} />`, or `icon={starred ? Star : Dot}`) and apply it as markup, `<props.icon />` or `<Icon />`
after `{ icon: Icon }`. An optional one (`icon?: Component`) renders nothing when it is not passed, and
`if props.icon { … }` may test whether it was. What the passed component needs, an `errored` for its failures, a `provide` for its contexts, a
`loading` for its first load, is checked where the receiver applies it, as for `children` (RG-4e). Any other read of
it is `COMPONENT_AS_VALUE`; applying a prop not declared `Component` is `UNKNOWN_COMPONENT`. It lowers to Solid's
`dynamicComponent`, so a new value swaps the component.
