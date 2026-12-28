# Solid main 2bed5c68c, with the fixes for #5758 and #5759

- Both tests pass, and so does every earlier test in this folder except `../removed-rows-return-blank.spec.tsx`, which expects more than Solid's rule gives.
- The two runs left on `8ec25a73b` pass: g-board-rx-haiku-1 seed 15 and g-board-rx-opus-4 limit seed 8.
- References: 0 defects. The 24 round 20 .rx apps grade as on `da97ee490`, except board-rx-haiku-3, which no longer fails limit seed 17 (`grades/`).
- 36 extra apps (`extra/`): one new failure, g-desk9-rx-opus-6 seed 12. Its page differs from the first click: since solidjs/solid#5739 the first pick shows no loading state (`../pick-in-action-waits.md`, solidjs/solid#5789). The session then takes other steps, and reaches an older bug that the oracle reports: a closed row comes back while its close is still being saved (`../closed-row-comes-back.md`, solidjs/solid#5790). Replaying the same steps on `8ec25a73b` shows that second bug too.
