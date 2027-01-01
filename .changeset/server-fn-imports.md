---
"@reactivescript/compiler": patch
---

Fixed: a server function that named a `fn`, an error class or a server function of another `.rx` file passed the check and
then failed to compile (`unbound one`). A `fn` it names, imported or not, may not name the client's things, directly or
through another `fn`: state or an action is `SERVER_CAPTURE`, `client` JS is `CLIENT_IN_SERVER`. Signatures now say so
(`reads(shown)`, `reads(client width)`). Also fixed: importing an export that shares its name with a private type, and
calling another file's wrapped server function (`one = GET(server fn …)`) from the page. For a server function to use a
library compiled before this, compile the library and print its `.d.rx` again; other uses need nothing. Scenario S-sf-4.
