---
"@reactivescript/runtime": patch
"@reactivescript/compiler": patch
---

Fixed: a guess that replaces a whole keyed list (`guess rows := rs => rs.map(…)` on `rows key id = …`) made every row a
new object, so each row's region was made again: a row's own sources (an error, a typed value) were lost, and its
awaits asked again, both when the guess showed and when it ended. A regression from boxed question stores
(#158, not yet released). The guess now reconciles by key, as an answer and a plain write do, so a row whose key stays keeps its region
(S-guess-keyed-rows).
It also keeps two actions apart whose whole-list guesses change fields of different rows: declining one takes its row back at
once, as before #158 (S-guess-keyed-rows-2). Guesses that add, remove or replace rows still hold together (S-guess-keyed-rows-3).
