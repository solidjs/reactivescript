# Solid main da97ee490, with the fixes for #5682, #5701, #5703 and #5704

- The tests for #5703 and #5704 pass. For #5701, Solid's own test passes; our draft expected the closed rows to stay out, which is not the rule (see `../removed-rows-return-blank.md`).
- g-board-rx-opus-6 seeds 7, 12, 15 and limit seeds 4 and 17 pass, and so does g-desk9-rx-opus-5 seed 7.
- References: 0 defects. Round 20 .rx apps: every grade is identical to `../main-0f7af14ff/grades`, so they aren't copied here.
- 36 extra apps (`extra/`): only three differ from `../main-0f7af14ff/extra`. g-board-rx-opus-6, g-desk9-rx-opus-5 and g-board-rx-opus-1 have no failing seed left without the card limit.
- g-board-rx-opus-4 seed 11 and limit seed 8 still fail, although #5635, which was blamed for them, is fixed: another Solid bug, `../opened-detail-old-items.md` (solidjs/solid#5721), at least as old as 889e7688c.
- g-board-rx-haiku-1 seed 15, g-board-rx-haiku-2 limit seed 12 and h-board-rx-haiku-6 limit seed 5 also still fail although #5636, #5639 and #5638 are fixed. Each is another Solid bug, in this order: `../rows-beside-answer.md` (solidjs/solid#5723), `../failed-list-asked-again.md` (solidjs/solid#5722), `../old-id-new-title.md` (solidjs/solid#5724). All three fail the same way on 80303fe5 (December 18).
- These five failed on 0f7af14ff too. `../main-0f7af14ff/README.md` left them out, which was a mistake.
- g-desk9-rx-opus-1 seed 8 is not a Solid bug.
