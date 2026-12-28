# Solid main 8ec25a73b, with the fixes for #5721, #5722, #5723 and #5724

- The tests for all four pass.
- Of the five runs that failed on `da97ee490`, three pass: g-board-rx-haiku-2 limit seed 12, h-board-rx-haiku-6 limit seed 5 and g-board-rx-opus-4 seed 11.
- g-board-rx-haiku-1 seed 15 still fails: `../rows-beside-failed-answer.md` (solidjs/solid#5758), a case the fix for #5723 doesn't cover.
- g-board-rx-opus-4 limit seed 8 still fails: `../old-items-new-card.md` (solidjs/solid#5759), an older Solid bug that shows only with the production builds.
- References: 0 defects. The 24 round 20 .rx apps: every grade is identical to `da97ee490`, so they aren't copied here.
- 36 extra apps (`extra/`): only those three runs differ from `../main-da97ee490/extra`. Nothing newly fails.
