---
"@reactivescript/compiler": patch
---

Fixed: `refresh x` where `x` is an equation that awaits nothing itself (`detail = fetched`) is now `INVALID_REFRESH_TARGET` (AC-4), as the spec already said. It re-ran nothing, so the re-ask never happened; refresh the equation or source whose `await` it reads (`refresh fetched`).
