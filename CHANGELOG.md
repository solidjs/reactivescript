# Changelog

## 0.5.0

**Changed**

- The guide shows how an action waits for the current answer of an equation with `until`.
- An action or handler can use `await published` to follow a named equation until it has an answer. Reactive reads already propagate pending, so the compiler reports `REDUNDANT_AWAIT` for the extra await there.
- The guide explains how a `deferred` equation lets a view opened during an update show the last answer at once.
- The guide explains when to replace a value directly and when to use a functional write so updates in the same instant compose.
- `GUESS_WHILE_LOADING` (AC-3a) now also covers a guess before a value's first answer. When the value's own
  `await` has no first paint (`cards = await fetchCards()`), a click that can guess it from an element no `loading`
  region or `disabled` covers is an error, whatever the click reads. Solid's dev build throws
  `OPTIMISTIC_WRITE_BEFORE_LOAD` there, but only when something clicks during the load. The check also follows a
  callback prop into what each parent binds to it (`onMove={move}`, `onAdd={(t) => { add(t) }}`).
- The guide's action clears its error with a plain write at the start and, to hide the old one at once,
  `guess saveError := ""` instead of `onFlush`; the catch writes the error once (07 decision 18, `guide/async.md` §3).
- Report `HELD_TRANSIENT_READ` when a view reads a source whose only change is held across an await and reset before it lands. Read the held value with `latest` or show progress with `pending?`. Testing `latest` in a guard also preserves the source's write type.
- The guide now explains how each `onFlush` callback starts a new instant and when to use separate callbacks for actions that should settle independently.

**New**

- An `.rx` component can take a component as a prop. Declare it `Component` (`props: { icon: Component }`), pass
  one (`<Button icon={Star} />`, or `icon={starred ? Star : Dot}`) and apply it as markup, `<props.icon />` or `<Icon />`
  after `{ icon: Icon }`. An optional one (`icon?: Component`) renders nothing when it is not passed, and
  `if props.icon { … }` may test whether it was. What the passed component needs, an `errored` for its failures, a `provide` for its contexts, a
  `loading` for its first load, is checked where the receiver applies it, as for `children` (RG-4e). Any other read of
  it is `COMPONENT_AS_VALUE`; applying a prop not declared `Component` is `UNKNOWN_COMPONENT`. It lowers to Solid's
  `dynamicComponent`, so a new value swaps the component.
- An `.rx` app can use components that live in JS, `@solidjs/router` among them. A JS module's `.d.rx` may declare
  `export component X(props: { … })`, and a fn whose result is `Component` is a factory: `Router = createRouter({ routes })`
  is applied as `<Router />`, and a route names its page as a `component` value (MO-11). With
  `children?: RouteDefinition[] inside component` in the declaration, a layout route's `provide`, `errored` and `loading`
  count for the routes inside it, and `? :` in the route table is checked both ways (MO-11g). A JS component, or a
  factory's, can fail with `Error` unless its declaration says `fails(…)`; `fails()` says it never does.

**Fixed**

- `affects rows` on a keyed equation (`rows key id = await …`) or a draft equation (`rows = draft(…) { … }`) handed Solid the equation's accessor, a wrapper
  around its projection, as #50 did for a keyed source. Solid's development build refused it (`INVALID_AFFECTS_TARGET`)
  and its production build ignored it, so `pending? rows` stayed `false` through a reload. The runtime now hands Solid
  the projection (S-affects-keyed-equation, S-affects-draft).
- `affects items` on a list or record source written with `:=` didn't reach its rows' fields in compiled apps, so
  `for r in items { pending? r.t }` stayed false while the action was out. `affects` now pends the source's fields too
  (AC-5; found by the compiler-vs-interpreter fuzzer).
- A page hung on a whole write (`rows := rs => [...rs, row]`, or `rows := [...]`) to a source with a question that
  is also guessed and written or guessed by path, while something read `pending? rows` (#158 regression, on Solid 2.0.6).
  Such a source is a store holding its answer one level down; a whole write now lands inside that answer, by key when the
  source is keyed and slot by slot otherwise, as a `:=` store's write does, instead of replacing it (ST-5a). A whole write
  to a source with a question that is written by path but never guessed no longer fails with "a root write to a derived
  store is not lowered yet".
- `rx-tsc` and the editor ignored a JS module's `.d.rx` (#144). A plain `.js` beside it failed `strict` with
  TS7016 (examples/router did, three times), and a typed `.ts` was checked against its own signatures, so a `ref`
  result written as an `Accessor` failed correct code. The type layer now checks the import against the `.d.rx` alone,
  for a module beside the `.rx` and for a package's own `.d.rx` (TY-4b). Hover shows the `.d.rx`'s type, and going to
  the definition lands on the import. Thanks to brenelz for the report, and to Dev Agrawal, whose #98 took this approach first.
- `deferred x = await … catch (e) => …` compiles. The checker accepted it, but the compiler refused it.
- When an effect's input re-ran to an equal value (`effect (n > 0)` as `n` went from 1 to 2), compiled apps ran the
  effect's cleanup but not its body, so a resource the body had set up was torn down while the effect still held. An
  input that re-runs to an equal value now does nothing, the cleanup included (EF-2); after a failed input the next value
  still fires (EF-2a), and the cleanup still runs once when the effect's region ends (#161).
- Fixed a reference interpreter discrepancy when overlapping actions guess the same value.
  After a partial reply, a functional guess now builds on the preview still on screen,
  preserving pending edits until settlement as the compiled app does (S-guess-overlap).
- A guess that replaces a whole keyed list (`guess rows := rs => rs.map(…)` on `rows key id = …`) made every row a
  new object, so each row's region was made again: a row's own sources (an error, a typed value) were lost, and its
  awaits asked again, both when the guess showed and when it ended. A regression from boxed question stores
  (#158, not yet released). The guess now reconciles by key, as an answer and a plain write do, so a row whose key stays keeps its region
  (S-guess-keyed-rows).
  It also keeps two actions apart whose whole-list guesses change fields of different rows: declining one takes its row back at
  once, as before #158 (S-guess-keyed-rows-2). Guesses that add, remove or replace rows still hold together (S-guess-keyed-rows-3).
- Track held promises by local binding. When two branches use the same variable name, each branch now observes early rejections until its own await or the end of the action.
- An action that asked two questions together and awaited them one after the other (`let a = ask("A"); let b =
  ask("B"); let x = await a catch …; let y = await b catch …`) raised a global `unhandledrejection` when B failed while
  the body waited on A, though `await b catch …` caught it. An action now owns the answers it holds (AC-1i): a binding
  used only by `await` is observed as it is bound, so its rejection reaches only the `await` that consumes it, and one
  the body never consumes (it returned or threw first) is reported with `reportError` instead of disappearing (#126).
- A write by path could land on the wrong row. In `issues.list[indexOf(issues.list, i => i.id == id)].who := owner`
  after an `await`, the index was found on the list as the run read it, while the write landed on the list as another
  action held it, so a move held meanwhile sent the owner to another issue. A key that reads the source it writes is now
  found at the write, on the setter's draft, as Solid does when the lookup is inside `setStore` (W-7). An index found
  earlier and kept in a local, or found by a `fn` that reads the list, then used for a write after an `await`, is now
  `STALE_INDEX` (AC-1k). Reported by Dev
  Agrawal (Clots).
- `GUESS_WHILE_LOADING` and `UNGUARDED_SNAPSHOT` now catch a button that sits between two `loading` regions: a value read
  only in the inner region is still loading while the button is on screen, so the outer region doesn't cover it. Same for
  a nested `errored` region, for the failures it catches (R-8, AC-3a).
- `rows == null` (or `!=`) on a list kept as a store never read the list, so it didn't count as loading: a button
  with `disabled={rows == null}` inside `loading` was there, enabled, before the answer, and its handler threw
  `NotReadyError`. The comparison now waits for the answer, and fails if the question fails (S-store-11).
- Two `onFlush` callbacks registered in one step ran as one instant in the reference interpreter, while Solid,
  and so the compiled app, flushes each on its own. EF-8 now follows Solid: callbacks keep their call order, and each is
  its own run and instant, so `onFlush(() => { x := 2 }); onFlush(() => { y := 1 })` shows `y` at once even when `x`
  joins an action's hold. Put writes that must land together in one callback (S-flush-2, #121).
- A `source x = await …` that is written, guessed or probed by path keeps a loaded list a list. Its store started as a record, so once a list landed `x.map`, `x.length` and `for … in x` failed, and a null answer read as empty. The store now holds the answer one level down, so a list, a record or null all land as they are, and a refresh to a shorter list drops the rest.
- `refresh x` where `x` is an equation that awaits nothing itself (`detail = fetched`) is now `INVALID_REFRESH_TARGET` (AC-4), as the spec already said. It re-ran nothing, so the re-ask never happened; refresh the equation or source whose `await` it reads (`refresh fetched`).
- `refresh a` did nothing when `a` ends in `await … catch` (`a = await fetch("A") catch (e) => e.message`):
  the runtime handed Solid the catch boundary's accessor instead of the equation's question, which a production build
  skips silently and a development build refuses. `refresh a` now re-asks the question, after an answer or a caught
  failure, keeping the last value on screen while it waits, and `affects a` marks it (AC-4, AC-5, #133).
- The guide and spec now say what a saved list or record source holds, as compiled apps and Solid behave. Passing `selected` hands over the live store, so after `selected := [3]` a `batches[0].ids` saved from `submit(selected)` reads `[3]`; pass `[...selected]` to keep a copy (#154). The reference interpreter now agrees.
- A server function that named a `fn`, an error class or a server function of another `.rx` file passed the check and
  then failed to compile (`unbound one`). A `fn` it names, imported or not, may not name the client's things, directly or
  through another `fn`: state or an action is `SERVER_CAPTURE`, `client` JS is `CLIENT_IN_SERVER`. Signatures now say so
  (`reads(shown)`, `reads(client width)`). Also fixed: importing an export that shares its name with a private type, and
  calling another file's wrapped server function (`one = GET(server fn …)`) from the page. For a server function to use a
  library compiled before this, compile the library and print its `.d.rx` again; other uses need nothing. Scenario S-sf-4.
- A JavaScript module imported only for a server function stayed in the client bundle when it does something as it
  loads (opens a database, makes a client), because the compiled page still bound its import. The page now binds no import
  that is `server` JS, by its import or its `.d.rx`, or that a server function names and the page's own code does not, so
  Solid's directive pass can drop it (SF-5a). A module the page's code names anything of still ships whole, be it an error
  class in a `catch`, or a function an `.rx` `fn` calls, even if only server functions call that `fn`. Scenario S-sf-3 (#148).
- On the server, a component's `provide` leaked to the components rendered after it (its siblings, and the rest of
  its parent's view), because the server build calls a component in its parent's owner and the provision was written
  there. A component that provides now runs in an owner of its own (transparent, so hydration keys do not change), as
  on the client (RG-7b). Scenario S-context-2.
- A stale read moved into an action the run calls was accepted: after `count := 1`, calling `record()` whose body
  reads `count` sees the committed value, as an inline read does. `STALE_OWN_READ` (AC-1d) now follows actions called by
  name and names the call; pass the value as an argument instead. In the same way, `add(issued + 1)` where `add` writes
  its argument back to `issued` before its first `await` is now `STALE_NEXT_READ` (AC-1h) (#116).
- On Solid 2.0.6 a store proxy answers `$TARGET` with `undefined` (solidjs/solid#4906), which the runtime used to
  tell a store from a plain value and to compare through one. An effect over a store halted on mount (S-effect-store-1),
  a field's cleanup no longer removed its row (S-region-7), and `latest` of a store kept a stale value (S-store-7). The
  runtime now tells a store by `v[$PROXY] === v` and compares rows as the proxies they are (solidjs/solid#5512). A row
  read from a store is not `==` to the record that was written in, so find a row you passed in by its key (06 ST-2d).
  The reference now runs on Solid 2.0.6, where `pending?` under a new question under a guess reads `true` (DV-22 retired)
  (#129).
- Testing a list kept as a store as a whole, `!rows`, `rows ? … : …`, `rows && …`, `rows || …`, `rows ?? …` or
  `if rows { … }`, never read it, so it showed before the answer (as if loaded) and did not fail when the question
  failed. Each such test now reads a store, waiting for its answer and failing with its question, as `rows == null`
  does since S-store-11; a handler's test still reads nothing (S-store-12).

## 0.4.0

Built and tested against Solid 2.0.6 (the runtime's peer range, `^2.0.0-rc.23`, is unchanged).

**Changed**

- `catch` follows only an `await`: `await f(x) catch (e) => alt` makes a matching rejection the answer. A `catch` after
  anything else is the new compile error `CATCH_NOT_ON_AWAIT` (R-f-4). Show a failed value with an `errored` region
  where it is read; in a handler or action, read it inside `try { … } catch (e) { … }`; write validation as a value
  (`""` or a message), not a thrown class.
- `UNGUARDED_SNAPSHOT` (R-8) looks through components: a callback prop given to a component, and a component's handler
  that reads `props.f`, are checked against what each site passes and what the component's regions show. A click that
  reads a list its region never shows (another column's cards, say) is now a compile error instead of a failure thrown
  out of the click. A `disabled` that reads the value only behind `&&` or `?:` covers it only where the site's props
  make that read.
- Equations are evaluated eagerly, as Solid's `createMemo` is (E-3, ruled 2026-12-19). An equation over a source an
  action holds and a source a plain write changes makes that write wait for the action, even when nothing reads the
  equation; a view expression that reads both directly does not (H-3, EF-8). `guide/async.md` covers it, and a
  `provide x = { a, b }`, which is one equation, couples its fields the same way: give independent values their own
  contexts (#75, #76, #77).

**Fixed**

- `latest x` read after the same run wrote `x` was accepted, but it misses that write (it shows the writes other
  changes hold, not this run's, AC-1h). It is now `STALE_OWN_READ` (AC-1d), with a message that names `latest`.
  Reading `latest x` before the write stays valid (#112).
- An action called inside a functional write (`seq := v => { add(v + 1); return v + 1 }`) was accepted. It is now the
  compile error `ACTION_IN_SETTER` (W-6), which names the call: compute the value, write it, then call the action
  (#113).
- App builds (`app()`, the Vite front end) registered every binding in the conformance harness's registry
  (`__rt.reg`), which nothing pruned, so each mount kept its accessors alive. They register nothing now; an equation's
  hoisted flights are tied to it directly for `refresh` (CP-4c, #80).
- An element's `ref={o.f}` read an equation tracked in the element's setup, which Solid's dev build reports as
  `STRICT_READ_UNTRACKED`. A ref is read once, untracked, as `peek` reads (07 §4, #79).
- A JS import named like a built-in (`import { fetch } from "./lib.js"`, also `map`, `filter`, `len`, `str`, `sum`,
  `every`, `indexOf`, `fail`, `log`, with or without an alias) was bound to the scenario prelude's function instead of
  the module's export. It is the import now; only `./prelude` binds the built-ins (MO-8c, #74).
- A name a JS module's `.d.rx` declares `export type` compiled to a value import, and the bundle failed with
  `MISSING_EXPORT`. It binds nothing now, and an import of only types does not load the module (MO-8d, #78).
- `"\n"`, `"\t"`, `\x41`, `\u{1F30D}` and JavaScript's other escapes in string and template literals lost their
  backslash and became the letter (`"a\nb"` showed `anb`). They are cooked as JavaScript does; a legacy numeric escape
  or an escape that is not a Unicode scalar is a parse error (07 §3, #73, S-surface-escapes).
- `affects` on a keyed or structured source that takes a guess threw `INVALID_AFFECTS_TARGET` in a dev build, so the
  action never reached its `await`, and did nothing in a production build, so `pending?` stayed false (#50,
  S-affects-keyed).
- A keyed source that takes a guess (`source rows key id = q.rows`) merges each answer by key instead of replacing every
  row, so a row's readers re-run only when its own leaves change (#51).
- The guide's action example (`guide/async.md` §3) lost an error thrown before the first `await`: the `onFlush` clear
  ran after the catch. The catch now writes the error through `onFlush` as well (#52).
- A `catch` expression read with no observer (a component `fn` called from a handler or an action) built a fresh error
  boundary, which had no value while a `refresh` was out, so the click threw `NotReadyError` and was lost. It is now a
  snapshot: the committed value, or the alternative on a matching failure (R-8, S-catch-snapshot).
- A functional write to a path of a store (`cart.items := items => [...items, 2]`) stored the function instead of
  applying it to the path's value (W-6, #96, S-store-9).
- The Vite front end kept serving a failed build after the imported module that caused it was restored or fixed, until
  the entry changed or the dev server restarted. A failed build is no longer reused (#84, #95, thanks @cgaaf).
- In an editor, typing a handler with an unclosed block at the end of the file (`onClick={() => { c`) made the language
  server's parse spin for seconds. The parse now stops there with an ordinary parse error (#91, thanks @brenelz).

**New**

- `MUTATING_METHOD` (W-1a): `push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`, `fill` or `copyWithin` on a
  value reached from a source, an equation, props or a context is refused. `store.users.push(2)` compiled, and Solid
  dropped the write, warning only in a dev build (#97). Write it explicitly: `store.users := us => { us.push(2) }`.
- A functional write's parameter is a draft, as in Solid's store setter (W-6): a block that changes it in place and
  returns nothing writes the changed draft (`store.users := us => { us.push(2) }`); a returned value is written instead.
  `us => us.push(2)`, which would write push's result, is `MUTATING_METHOD` (S-store-10).
- `ARGUMENT_COUNT` (AC-1f): a call of an action declared in the module with another number of arguments than its
  parameters is refused.
- `props` in a component declared without props (`component C()`) is `UNBOUND` (RG-4b); it read `undefined`.
- `guide/async.md`: "One store over the server"; the `GUESS_WHILE_LOADING` advice says what holds when a selection
  changes while a guess is out (05 DV-22).
- Under `vite dev`, an edit inside a dependency's components re-renders them in place instead of reloading the page:
  the module's top-level sources and every other component's state are kept. An edit to the module's top level or to
  an entry still reloads. The runtime's new `@reactivescript/runtime/hot` entry does the swap; it needs a
  `@solidjs/vite-plugin` with the front end's `hotUpdate` hook (3.0.1 or later; #68, thanks @brenelz).
- A Zed extension for `.rx` and `.d.rx` (`tooling/zed-rx`), on the tree-sitter grammar: highlighting, outline,
  injections, and the same language server as VS Code, installed from npm (#92, thanks @oddcelot).
- A playground at [reactivescript.dev/play](https://reactivescript.dev/play/): write `.rx` and see it as Solid 2.0
  primitives beside the checker's diagnostics, compiled in the browser, with a Solid → `.rx` prototype (#70, #106,
  thanks @brenelz).

## 0.3.1

**New**

- Spread attributes in markup, `<button {...rest}>` and `<Inner {...rest} />`, lowered to Solid's spread and `merge`:
  later attributes override, and each field keeps updating (07 §4, S-surface-5).

## 0.3.0

`@reactivescript/compiler`, `@reactivescript/runtime`, `@reactivescript/language-server` and the editor extension,
together.

**Breaking**

- `UNGUARDED_SNAPSHOT` (R-8) is stricter: an `errored` region or `disabled` covers a failure only when it reads the
  value. A region whose content reads `x` only under `pending? x` never shows its fallback, so it no longer counts
  (#58).

**New**

- Solid libraries (MO-10): declare a primitive once in a `.d.rx` (`export pure fn createToggle(v: boolean): [ref
  boolean, (v: boolean) => void]`) and use it like .rx: it is called once, `ref` arguments go in as accessors, readers
  are read without a call, and setters are io. A package's `.d.rx` sits beside the file its import resolves to.
  `guide/libraries.md` (#57).
- The guide (shipped in `@reactivescript/compiler`) places data by its lifetime: what a visit, a write or the screen
  needs, with a module only for data whose writes outlive their page (#58, #59).

**Fixed**

- `refresh` of a keyed equation re-asks it. It used to re-ask nothing in compiled code (#58).

## 0.2.0

`@reactivescript/compiler`, `@reactivescript/runtime`, `@reactivescript/language-server` and the editor extension,
together.

**Breaking**

- `optimistic` is now `guess` (`guess todos := …`), and errors clear with `onFlush` (#47). `optimistic` is no longer
  a keyword.
- A new check, `GUESS_WHILE_LOADING` (AC-3a): a guess written before its value has been shown is an error (#53).

**New**

- `rx-tsc`, in `@reactivescript/language-server`: TypeScript's `tsc` with `.rx` files in the program, for CI (#41).
- `else if` in markup: `{if a { … } else if b { … } else { … }}`.
- A guess over an equation, as Solid's `createOptimistic(fn)` (#48).
- Destructuring (RG-4b): live in declarations, a snapshot in `let`, with rest (#49).
- Parse errors are coded and name the JS or React habit they come from; every code has a page in
  `guide/diagnostics.md`, linked from Vite, `rx-tsc` and the editor (#42).

**Fixed**

- A relative JS import (`import pure { f } from "./util.js"`) compiles to an ES import. It used to fail as "not in
  the scenario prelude", so a package.json `#imports` alias was needed. `./api` is still the app's injected API.
