# desk9 in Exact 3

The board reference for the `exact3` arm (harness/exact3.mjs): Exact main 2feae0a7 (2026-12-21), the Exact 3 rewrite.
Ported from reference/desk9/contract (the Exact team's own reference) (Exact 2, 8c742e6a). Exact 3 has no `overlay` hook ("If several writes can be
outstanding, track the proposed changes in state and pass them explicitly", docs/site/pages/typescript.md), so:

- `writes` (Contract state) keeps every write the page sent, by send number.
- app.ts keeps each write's outcome (trusted browser sources share module state); each read answers with `covers`,
  the writes whose reply had landed when it was asked.
- `shownIssues`/`shownTitle`/`shownComments`/`shownLabels`/`shownSettings` (pure TypeScript resources) lay the writes still out over each answer.
- The outcomes are read per kind (`assignsDone`…): Exact holds a resource's refresh while another pending mutation also
  refreshes it, so one shared outcomes read would not show a decline until every other write had answered.
- The web host prefixes a TypeScript read's error message with the source's name; `message` strips it.

Grade (GRADE.txt): 77/77 hidden, 38/38 overlap, fuzz 0/20; with the decline-answering server 77/77 and 38/38.
