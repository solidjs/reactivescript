---
"@reactivescript/compiler": patch
---

Changed: `GUESS_WHILE_LOADING` (AC-3a) now also covers a guess before a value's first answer. When the value's own
`await` has no first paint (`cards = await fetchCards()`), a click that can guess it from an element no `loading`
region or `disabled` covers is an error, whatever the click reads. Solid's dev build throws
`OPTIMISTIC_WRITE_BEFORE_LOAD` there, but only when something clicks during the load. The check also follows a
callback prop into what each parent binds to it (`onMove={move}`, `onAdd={(t) => { add(t) }}`).
