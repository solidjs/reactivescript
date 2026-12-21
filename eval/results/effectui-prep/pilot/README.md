# Effect UI pilot (2026-12-21, effect 4.2.1, --brief plain --inline-docs)

One Opus and one Haiku desk per task, to check the arm before the round. All four built and passed their visible
tests. Raw defects (no holds excused): board Opus 7, board Haiku 6, desk9 Opus 3, desk9 Haiku 14.

Traced:
- board Opus used queries + optimistic patches (decline fails the Command, as the docs say). All 6 fuzz holes:
  card count vs open checklist's progress disagree (two entries settling apart, the documented cross-entry tear;
  our reference avoids it by counting the selected card from its checklist). Overlap "earlier move declined while a
  later move is out": card shows in To do and Done (its own hidden-original-row scheme) = agent code.
- board Haiku: cards in the Model, loads as Subscriptions (no queries): same overlap failure + limit/fuzz = agent code.
- desk9 Opus: pending-operation ledger over Command loads (no queries). 2 overlap: a comments/labels load drops the
  in-flight post/add (guess lost, not a hold) = agent code; fuzz seed 12 duplicate comment at rest.
- desk9 Haiku: Commands wrapping api calls, no queries. 12 overlap: loads landing during a write drop its guess (list,
  detail, comments, labels, count) = agent code.
Three of four agents skipped `Query` and kept server data in the Model (the Foldkit/early-rx ledger habit).
