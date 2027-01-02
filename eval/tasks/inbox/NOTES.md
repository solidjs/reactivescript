# Inbox task: reviewer notes (never shown to agents)

DRAFT 2027-01-01 (Pacific), for Ryan's review. Brief only: no tests, fake server, references or runs yet.

## Why this task

Board and desk9 have no live data, and shop turned out too easy: every cart call answered the whole cart, so "the last
answer plus my unanswered changes" was a complete solution in any framework. Exact uses an inbox both in its agent
benchmark and in its web workloads. The hard parts here:

1. **One fact, four askers.** A thread's unread mark and folder come from `fetchThreads`, `fetchCounts`, `searchThreads`
   and `fetchThread`, each answered on its own. No answer holds the whole state.
2. **Live changes under unanswered ones.** `onChange` makes the app ask again while its own changes are out. An answer
   that doesn't know about an archive must not bring the row back.
3. **Counts that can't be read off the screen.** The closed folder's count comes from the server plus the app's own
   changes.
4. **One change to many rows, undone as one**, possibly before the change is answered.
5. **Selection against a list that changes by itself.**

## What shop taught us

- The server's answers to changes carry only ids.
- Overlapping changes may settle together (One mailbox, 4), so an app that holds them is as right as one that doesn't.
  Shop required each decline to show as it arrived, which drove all six `.rx` Opus agents away from `guess`.
- New mail may wait for the user's own changes (One mailbox, 5), for the same reason.
- The brief says what the server guarantees about order, so that no careful app fails on an assumption.

## Against `ux-principles.md`

Changes at once (U3); declines go back with a message, and a failed update says so and can be retried (U5); rows stay
during an update (U1); places agree or the page says `updating` (U2); a failed thread leaves the lists working (U4).
Switches, retries, old errors and search use the approved wording.

## Choices taken by default (vetoable)

- `onChange` says only that something changed. Sending the new thread itself would prescribe merging events by hand.
- No replying: desk9's comments and board's adds already cover adding.
- One `change-error` for every kind of change.
- No paging. The closed folder's count still needs the server.
- The server handles changes in the order sent, so undoing an unanswered change has one right result.

## Keeping or dropping it

Pilot first: the `.rx` and React references, then three Opus and three Haiku apps each. Build the other four references
only if Opus doesn't score 0 in both. Keep the task if it separates the frameworks, whoever wins.
