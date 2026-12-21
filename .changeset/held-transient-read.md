---
"@reactivescript/compiler": patch
---

Changed: report `HELD_TRANSIENT_READ` when a view reads a source whose only change is held across an await and reset before it lands. Read the held value with `latest` or show progress with `pending?`. Testing `latest` in a guard also preserves the source's write type.
