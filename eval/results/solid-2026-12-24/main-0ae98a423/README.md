# Solid main 0ae98a423, with the fixes for the rest of #5845, #5860 and #5861

- The issues' tests pass in the dev and production builds, and so does every earlier test in this folder except the two `../removed-rows-return-blank` ones, which expect more than Solid's rule gives.
- All nine runs that failed on `ff0c2cf15` pass.
- All 62 apps were rerun (`grades/` and `extra/`). Nothing newly fails against `2bed5c68c`, the last build before the regressions. Two files differ: g-desk9-rx-opus-6 goes from 1/20 to 0/20 (solidjs/solid#5789, solidjs/solid#5790), and h-board-rx-haiku-3 has one declined move fewer with the same result.
- References: 0 defects.
