# Effect UI board reference

`effect/ui` in effect 4.2.1, built from its own mechanisms (queries, Commands, optimistic patches), with the board as
ONE query entry so a write's guess gives way to the server's answers all at once (Ryan 2026-12-21: "I'd take single
board over invent a different optimistic system").

- `GetCards({column})` is one query per column; it does the fetching, retry (`invalidates` its entry) and re-asks.
- `GetBoard` is a `Query.StreamService` that follows the three columns (`GetCards.changes`, the docs' "a stream that
  reads `Other.changes(args)` follows that entry's server value"). Each column shows as soon as it answers; once a
  column has shown, the board takes new answers only when no shown column is out being asked again, and sends an
  element only when the board changed. Every element confirms the writes' held guesses, so this is what keeps a moved
  card from showing in two columns while one column's re-ask is back and another's isn't.
- Every write patches `GetBoard` and invalidates the columns it touched (re-ask on accept and decline, ruled
  2026-12-05). A decline is the body's typed failure (`Command.match` where the page issues it), so its guess drops
  at once.
- A failed column stays failed on the board while it is retried; the page shows it loading from the column's own
  entry, so a retry is not an element that would confirm other writes' guesses.

- A move's guess places the card as the board shows it at that moment (another write's answer may have changed its
  count), not as it was clicked.
- The selected card counts from its checklist once that has loaded: the checklist is a second entry, and an item
  write's re-asks land in it and in the board at different times (seeds 34/42 showed card and progress disagreeing).

Grades (2026-12-21, effect 4.2.1): visible 26/26, hidden 45/45, overlap 26/26, fuzz 0/20 (and 0/40 on seeds 21-60),
limit 3/3, limit fuzz 0/20 (0/40 on 21-60).
The per-column version (`../effectui-optimistic`) scored fuzz 3/20 + limit 1/20 from the documented cross-entry tear.
