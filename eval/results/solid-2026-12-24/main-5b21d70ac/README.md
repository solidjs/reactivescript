# Solid main 5b21d70ac, with the fixes for #5789 and #5790

- Both tests pass, and so does every earlier test in this folder except `../removed-rows-return-blank.spec.tsx`, which expects more than Solid's rule gives.
- g-desk9-rx-opus-6 seed 12, the run they came from, passes.
- References: 0 defects.
- 18 board runs fail that passed on `2bed5c68c`. All 18 are Solid regressions that have not been released; the desk9 apps have none. Each run was repeated on the builds just before and after the commit it is put down to.

| came with | runs | cause |
|---|---|---|
| solidjs/solid#5824 | 13, in 9 apps | `../guess-never-ends.md` (solidjs/solid#5844): a guess stays on screen for good |
| solidjs/solid#5778 | 5, in 5 apps | `../moved-row-wrong-title.md` (solidjs/solid#5845): a moved card's detail mixes its new column with its old place |

The #5824 runs: board-rx-opus-1 11, 14, limit 7 and 20; board-rx-opus-6 limit 20; board-rx-haiku-5 10; g-board-rx-opus-2 11; g-board-rx-opus-3 limit 10; g-board-rx-opus-4 limit 4; g-board-rx-opus-5 11 and limit 20; h-board-rx-haiku-3 10; h-board-rx-haiku-6 limit 6.

The #5778 runs: board-rx-opus-2, -3 and -4 10; g-board-rx-opus-4 10; g-board-rx-haiku-1 limit 15.

The small tests were cut down from one run of each group. The other runs are matched by commit, so rerun them all once the fixes are in.

A third regression came from a random tester, not from an app: `../edits-never-go-away.md` (solidjs/solid#5846), since solidjs/solid#5731.
