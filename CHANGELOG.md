# Changelog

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
