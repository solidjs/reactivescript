---
"@reactivescript/runtime": patch
---

Fixed: a `source x = await …` that is written, guessed or probed by path keeps a loaded list a list. Its store started as a record, so once a list landed `x.map`, `x.length` and `for … in x` failed, and a null answer read as empty. The store now holds the answer one level down, so a list, a record or null all land as they are, and a refresh to a shorter list drops the rest.
