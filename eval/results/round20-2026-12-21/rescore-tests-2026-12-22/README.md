# Round 20 re-scored with the empty-input test fix (2026-12-22)

Builds on rescore-oracle-2026-12-22 (new fuzz oracle). The three board hidden tests "add-card with an empty input adds
nothing", "rename with an empty title-input asks nothing" and "add-item with an empty input adds nothing" clicked the
button even when the app disabled it; Playwright waits for a disabled button and the click timed out, so an app that
disables the button while the input is empty (a valid way to do nothing) failed all three. They now use
`app.clickIfEnabled` (harness/driver.mjs). Every board app and reference re-ran the board hidden tests (hidden/);
nothing else changed. All 6 board references still pass 45/45.

Board, mean defects per app, before → after:
| arm | Opus | Haiku |
|---|---|---|
| Exact | 6.33 → 3.83 | 21.33 → 20.00 |
| Effect UI | 1.83 | 8.67 → 8.33 |
| rx, React, XState, vanilla | unchanged | unchanged |
