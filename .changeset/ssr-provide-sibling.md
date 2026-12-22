---
"@reactivescript/compiler": patch
"@reactivescript/runtime": patch
---

Fixed: on the server, a component's `provide` leaked to the components rendered after it (its siblings, and the rest of
its parent's view), because the server build calls a component in its parent's owner and the provision was written
there. A component that provides now runs in an owner of its own (transparent, so hydration keys do not change), as
on the client (RG-7b). Scenario S-context-2.
