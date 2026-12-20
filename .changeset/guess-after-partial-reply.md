---
"@reactivescript/compiler": patch
---

Fixed a reference interpreter discrepancy when overlapping actions guess the same value.
After a partial reply, a functional guess now builds on the preview still on screen,
preserving pending edits until settlement as the compiled app does (S-guess-overlap).
