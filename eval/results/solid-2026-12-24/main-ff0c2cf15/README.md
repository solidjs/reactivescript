# Solid main ff0c2cf15, with the fix for #5844, #5845 and #5846

- The three tests pass, and so does every earlier test in this folder except `../removed-rows-return-blank.spec.tsx`, which expects more than Solid's rule gives.
- References: 0 defects.
- Of the 18 board runs that newly failed on `5b21d70ac`, the 13 behind solidjs/solid#5844 pass and 5 still fail.
- 4 more runs fail that passed on `5b21d70ac`.

| runs | cause |
|---|---|
| board-rx-opus-2, -3 and -4 10; g-board-rx-opus-4 10 | the rest of solidjs/solid#5845: `../moved-row-beside-list.spec.tsx` |
| g-board-rx-haiku-1 limit 15 | `../limit-misses-second-guess.md` (solidjs/solid#5861), since solidjs/solid#5778 |
| g-board-rx-haiku-6 14; g-board-rx-opus-6 limit 17; desk9-rx-opus-5 14; desk9-rx-haiku-1 14 | `../toggle-while-switching.md` (solidjs/solid#5860), since solidjs/solid#5841 |

All nine fail the same way on `cece03431`, the next commit on main. The first four pass there with the source change of solidjs/solid#5847.

The small test for solidjs/solid#5841 was cut from the two board runs' last steps; the two desk runs (an old title after a rename) are matched to it by commit.
