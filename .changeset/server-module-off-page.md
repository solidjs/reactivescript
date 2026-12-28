---
"@reactivescript/compiler": patch
---

Fixed: a JavaScript module imported only for a server function stayed in the client bundle when it does something as it
loads (opens a database, makes a client), because the compiled page still bound its import. The page now binds no import
that is `server` JS, by its import or its `.d.rx`, or that a server function names and the page's own code does not, so
Solid's directive pass can drop it (SF-5a). A module the page's code names anything of still ships whole, be it an error
class in a `catch`, or a function an `.rx` `fn` calls, even if only server functions call that `fn`. Scenario S-sf-3 (#148).
