# S-sf-4 — A server function names what another module declares

Rules exercised: SF-1d, SF-3, SF-5c, SF-7a, SV-5; MO-1b, MO-6b, MO-9b.

## Modules

```rx
-- module: ./api.d.rx
export pure fn lookup(id: number): Promise<{ id: number; name: string } | null>
```

```rx
-- module: ./screen.d.rx
export client pure fn width(n: number): Promise<number>
```

```rx
-- module: ./steps.rx
import { width } from "./screen"
export source at := 0
action next() { at := at + 1 }
fn pick(on: boolean) => on ? next : null
export fn step(on: boolean) => pick(on)
export fn widths(ns: number[]) => ns.map(width)
```

```rx
-- module: ./text.rx
type dots = number
fn wrap(s: string) => "*" + s
export fn dots(n: number) => n <= 0 ? "" : "." + dots(n - 1)
export fn tag(s: string) => wrap(s)
type tag = string
```

```rx
-- module: ./names.rx
import pure { GET } from "@solidjs/web/server-functions"
import { lookup } from "./api"
import { dots, tag } from "./text.rx"
export error NoUser(id: number) => `no user ${id}`
export source shown := 1
type isShown = boolean
fn wrap(s: string) => "[" + s + "]"
export fn label(s: string) => wrap(tag(s) + dots(2))
export fn find(id: number) => lookup(id)
export fn check(id: number) => id > 3 ? throw NoUser(id) : id
export fn isShown(id: number) => id == shown
export quote = GET(server fn (s: string) { return "'" + s + "'" })
```

```rx
-- module: ./users.rx
import { NoUser, find as look, label, quote } from "./names.rx"
export server fn load(id: number) {
  let u = await look(id)
  if (u == null) { throw NoUser(id) }
  let quoted = await quote(u.name)
  return label(quoted)
}
```

## Program

```rx
import { load } from "./users.rx"
import { NoUser, check, isShown, quote } from "./names.rx"
fn wrap(s: string) => "(" + s + ")"
server fn title(id: number) {
  let name = await load(check(id))
  return wrap(name)
}
export default component App() {
  source id := 1
  name = await title(id)
  hello = await quote("Hi")

  errored fallback(e) { <p>failed</p> } {
    errored fallback(e: NoUser) { <p>nobody: {e.message}</p> } {
      loading fallback { <p>…</p> } { <p>{hello} {name}{isShown(id) ? "!" : ""}</p> }
    }
  }
}
```

What a server function names of another module it may name of its own
(SF-3): a value `fn`, with whatever that one names in its own module — a
helper (three modules each have a `wrap`), another import, a JS import, an
error class, itself — an error class, or another server function, a
wrapped one (`quote`, SF-1d) included; the page calls that one too. A type
a module keeps to itself hides no export of the same name (`dots`, `tag`,
`isShown`), before it or after. The class it throws is the one the page's boundary tests. The source `shown`
is in the same module and is the page's: a server function's request does
not make it.

## Frames

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "lookup:1" { id: 1, name: "Ann" } | `'Hi' ([*'Ann'..])!` |
| 2 | handler `id := 2` | `'Hi' ([*'Ann'..])!` |
| 3 | resolve "lookup:2" { id: 2, name: "Bo" } | `'Hi' ([*'Bo'..])` |
| 4 | handler `id := 3` | `'Hi' ([*'Bo'..])` |
| 5 | resolve "lookup:3" null | `nobody: no user 3` |

## Variant: the function called throws

| instant | action | frame |
| ------- | ------ | ----- |
| 0 | mount | `…` |
| 1 | resolve "lookup:1" { id: 1, name: "Ann" } | `'Hi' ([*'Ann'..])!` |
| 2 | handler `id := 4` | `nobody: no user 4` |

## Rejected variants

```rx
-- reject: SERVER_CAPTURE
import { isShown } from "./names.rx"
server fn f(id: number) { return isShown(id) }
export default component App() { <p>x</p> }
```

`isShown` reads `shown`, and its signature says so (`reads(shown)`, MO-9b):
an imported `fn` is refused where one of the module's own is.

```rx
-- reject: SERVER_CAPTURE
import { step } from "./steps.rx"
server fn f() { return step(true) }
export default component App() { <p>x</p> }
```

`step` names an action through a `fn` its module keeps to itself: `reads(next)`.

```rx
-- reject: SERVER_CAPTURE
source n := 0
action next() { n := n + 1 }
fn step() => next
server fn f() { return step() }
export default component App() { <p>x</p> }
```

```rx
-- reject: CLIENT_IN_SERVER
import { widths } from "./steps.rx"
server fn f() { return widths([1]) }
export default component App() { <p>x</p> }
```

`widths` hands `client` JS to `map`, which is no call the checker sees; the
signature says what it names, `reads(client width)`.

```rx
-- reject: CLIENT_IN_SERVER
import { width } from "./screen"
fn widths(ns: number[]) => ns.map(width)
server fn f() { return widths([1]) }
export default component App() { <p>x</p> }
```
