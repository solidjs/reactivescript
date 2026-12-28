---
"@reactivescript/runtime": patch
"@reactivescript/compiler": patch
---

Fixed: `affects rows` on a keyed equation (`rows key id = await …`) or a draft equation (`rows = draft(…) { … }`) handed Solid the equation's accessor, a wrapper
around its projection, as #50 did for a keyed source. Solid's development build refused it (`INVALID_AFFECTS_TARGET`)
and its production build ignored it, so `pending? rows` stayed `false` through a reload. The runtime now hands Solid
the projection (S-affects-keyed-equation, S-affects-draft).
