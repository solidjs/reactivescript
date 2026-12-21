---
"@reactivescript/compiler": patch
---

Fixed: a stale read moved into an action the run calls was accepted: after `count := 1`, calling `record()` whose body
reads `count` sees the committed value, as an inline read does. `STALE_OWN_READ` (AC-1d) now follows actions called by
name and names the call; pass the value as an argument instead. In the same way, `add(issued + 1)` where `add` writes
its argument back to `issued` before its first `await` is now `STALE_NEXT_READ` (AC-1h) (#116).
