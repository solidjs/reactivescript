# Round 15 rescored with "a decline waits for its re-ask" (2026-12-05)

Ryan's ruling (2026-12-05): every write re-asks the answers it guessed on after the `try`, accepted or declined (as in
Solid's `examples/todos`). A declined write may keep its guess until that re-ask lands; the wait is a valid hold in
every arm, as long as nothing tears while the re-ask is out and the settled screen is right.

[`holds-decline-reask.mjs`](holds-decline-reask.mjs) replays every board test that declines a write (visible, hidden,
overlap) and the earlier hold probes that do, plus one new probe ("a move error stays when another move is accepted":
the decline may also wait for the other move's re-ask). Right after each decline it answers the re-asks that decline
started with the server's last answer for that key; between the decline and those answers the screen must be as before
or already settled. Run over the 44 board apps with a declining test still failing after the 2026-11-25 rescore
(`holds/`); `python3 score.py` -> [`score.txt`](score.txt) (fuzz and earlier probes from `../rescore-2026-11-25`).

- Board reference (rx-regions, re-asking after the try): fails 5 visible, 8 hidden and 9 overlap tests that expect an
  instant revert, and passes every one of them as a valid hold (this probe or the earlier ones); fuzz 0/20; the limit
  tests (`tasks/board/hidden-limit.mjs`) 3/3; `--limit` fuzz 0/20.
- Round 15 barely moves: its apps re-ask inside the `try` (or not at all), so a decline has nothing to wait for. One rx
  Haiku app gains one valid hold; board rx Haiku 19.67 -> 19.50; nothing else changes.
- The tests themselves still expect the instant revert, so for the next round the visible and hidden tests should answer
  a decline's re-asks as the server would (agents see the visible ones).
