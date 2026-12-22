# Round 20 rx regrade on Solid main ec9719273

Solid main ec9719273 contains the fixes for #5514, #5517, #5519 and #5520; all four repros in ../repro pass on it.
rx board + desk9 apps and both rx references regraded with the same tests, probes and score.py (desk9 hidden/overlap from grades-srv).

| | before (3ac4e7b61) | after (ec9719273) |
|---|---|---|
| board rx Opus | 2.33 | 0.83 |
| board rx Haiku | 10.17 | 10.17 |
| desk9 rx Opus | 0.33 | 0.33 |
| desk9 rx Haiku | 5.33 | 5.33 |

References: 0 / 0. Gone: every detail-column seed in opus-3/6 (#5514 family), seed 16 page error (#5517), opus-6 L5/L10.
Still failing on board: opus-1 s13 + L8, opus-3 L8 (count, held detail behind error fallback), opus-3 s11 (now a count tear),
opus-6 L15, haiku-5 L4 (was #5519 shape), haiku-4 s15 (write-before-load), haiku-3 (stalled app) seeds shuffled.
