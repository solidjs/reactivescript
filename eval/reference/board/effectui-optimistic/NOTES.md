# Effect UI board reference: one query per column (record of the gap)

Kept as the record of the documented cross-entry tear. The graded reference is `../effectui` (one board query over
the columns, Ryan 2026-12-21: "I'd take single board over invent a different optimistic system").

Written as effect's own guides show (`effect/ui` in effect 4.2.1): columns, checklist and archive are queries; every
write is a `Command.Service` whose `optimistic` patches lay its guess over the answers, and a decline is the body's
typed failure (`Command.match` where the page issues it), so the guess drops at once. Patches invalidate what they
touch on every exit, so every write re-asks on accept and decline (ruled 2026-12-05 for all arms). Each page provides
its own `Query.layer()`, so leaving a page discards what it loaded.

Grades (2026-12-21, effect 4.2.1): visible 26/26, hidden 45/45, overlap 26/26, limit 3/3. Fuzz 3/20, limit fuzz
1/20. All four holes have one cause, which Effect UI's docs describe (`Command.afterRefetch`: "two entries settling
apart can briefly show a patched row next to the refetched one"): an accepted move's guess is held per column until
that column's re-ask lands, so when one column's answer arrives first, the card shows in two columns until the
other's does. Ryan ruled 2026-12-21: count it as a defect (the framework's cost; agents' apps hit it too), so this
reference keeps these known holes.

Why no workaround (checked 2026-12-21): the docs' "written rows" overlay (ai-docs 04_data/30_stream-writes) fixes
out-of-order answers within one entry; this tear is across three entries. Writing a move's answer into all three
columns (as the React reference does with setQueryData) is refused by the cache while another run's patch is live
(`applyWrites`: "Under another run's live patch it isn't stored, and the entry goes stale"), and every hole has
overlapping moves. Ryan: a legitimate framework gap. `../effectui` avoids it with one board entry.
