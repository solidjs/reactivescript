---
"@reactivescript/compiler": patch
"@reactivescript/language-server": patch
---

Fixed: `rx-tsc` and the editor ignored a JS module's `.d.rx` (#144). A plain `.js` beside it failed `strict` with
TS7016 (examples/router did, three times), and a typed `.ts` was checked against its own signatures, so a `ref`
result written as an `Accessor` failed correct code. The type layer now checks the import against the `.d.rx` alone,
for a module beside the `.rx` and for a package's own `.d.rx` (TY-4b). Hover shows the `.d.rx`'s type, and going to
the definition lands on the import. Thanks to brenelz for the report, and to Dev Agrawal, whose #98 took this approach first.
