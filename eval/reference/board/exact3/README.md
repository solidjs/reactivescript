# board in Exact 3

The board reference for the `exact3` arm (harness/exact3.mjs): Exact main 2feae0a7 (2026-12-21), the Exact 3 rewrite.
Ported from reference/board/contract (Exact 2, 8c742e6a). Exact 3 has no `overlay` hook ("If several writes can be
outstanding, track the proposed changes in state and pass them explicitly", docs/site/pages/typescript.md), so:

- `writes` (Contract state) keeps every write the page sent, by send number.
- app.ts keeps each write's outcome (trusted browser sources share module state); each read answers with `covers`,
  the writes whose reply had landed when it was asked.
- `shownCards`/`shownItems`/`shownArchived` (pure TypeScript resources) lay the writes still out over each answer.
- The outcomes are read per kind (`movesDone`…): Exact holds a resource's refresh while another pending mutation also
  refreshes it, so one shared outcomes read would not show a decline until every other write had answered.
- The web host prefixes a TypeScript read's error message with the source's name; `message` strips it.

Grade (GRADE.txt): 45/45 hidden, 26/26 overlap, 3/3 limit, fuzz 0/20 and limit fuzz 0/20.
