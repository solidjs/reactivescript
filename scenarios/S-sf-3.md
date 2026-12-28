# S-sf-3 — `server` JS is not in the client bundle

Rules exercised: SF-5a, SF-7a; MO-8, MO-10c.

## Modules

```json
-- module: ./node_modules/@demo/db/package.json
{ "name": "@demo/db", "exports": { ".": "./index.js", "./log": "./log.js" } }
```

```rx
-- module: ./node_modules/@demo/db/index.d.rx
// opens its connection as it loads
export server pure fn findUser(id: number): Promise<{ id: number; name: string }>
export server pure fn findAll(): Promise<object[]>
```

```rx
-- module: ./node_modules/@demo/db/log.d.rx
export server fn record(text: string)
```

```json
-- module: ./node_modules/@demo/ui/package.json
{ "name": "@demo/ui", "exports": { ".": "./index.js" } }
```

```rx
-- module: ./node_modules/@demo/ui/index.d.rx
export component Card(props: { children?: View }) fails()
export pure fn initials(name: string): string
```

```rx
-- module: ./users.rx
import { findUser } from "@demo/db"
export server fn loadUser(id: number) {
  let user = await findUser(id)
  return { name: user.name }
}
```

## Program

```rx
import server { record, record as unused } from "@demo/db/log"
import { Card } from "@demo/ui"
import { initials } from "@demo/ui"
import { loadUser } from "./users.rx"

server fn seen(id: number, unused: string) {
  record("seen " + id + unused)
  return true
}
server fn short(Card: string) {
  return initials(Card)
}
export default component App() {
  source id := 1
  user = await loadUser(id)

  errored fallback(e) { <p>error: {e.message}</p> } {
    loading fallback { <p>…</p> } { <Card><p onClick={() => { let record = await seen(id, "!") }}>{user.name}</p></Card> }
  }
}
```

A module of `server` JS may do something as it loads, such as opening a
database, so a bundler keeps it wherever an import of it is left. None is left
in the page: once Solid's directive pass has taken the server functions'
bodies out of a module (SF-7a), nothing in it names `@demo/db` or
`@demo/db/log`. It is so in the entry and in `users.rx`, and whether the
import says `server` or the declaration does.

A name counts by what it is bound to. `unused` is an import no server function
uses, though `seen` has a parameter of that name, so it is not imported. The
handler's own `record` is not the import. `Card` is the page's component,
though `short` has a parameter of that name: the page keeps it. `@demo/ui`
stays, as the page uses `Card`.

`npm run crate -- --lower` checks this on what each compiler writes; the
runners that execute have no `@demo/db` to run.
