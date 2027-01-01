# Round 21: the shop (2027-01-01)

72 apps: six frameworks, six Opus and six Haiku agents each, `eval/tasks/shop/brief-plain.md` with the framework's docs
inline. Solid main b8c324f6d, rx main eeccc6a, Exact main f181820aca (Exact 3), effect 4.2.3, React 19.2.0, TanStack Query
5.90.2, XState 5.32.6. Order seed 21 (`order.txt`).

## Mean defects

Failed hidden tests plus random-tester runs with a hole (20 per app), without the excused ones below.

| | Opus | Haiku | Haiku, each app |
|---|---|---|---|
| .rx | 0.00 | 1.17 | 1 2 2 0 1 1 |
| React | 0.00 | 0.00 | 0 0 0 0 0 0 |
| Effect UI | 0.00 | 0.17 | 0 0 1 0 0 0 |
| Plain JS | 0.00 | 0.17 | 0 0 0 0 0 1 |
| XState | 0.00 | 1.33 | 0 0 6 0 2 0 |
| Exact 3 | 0.00 | 10.83 (0.40 without the unfinished app) | 0 1 0 63 0 1 |

Tokens and time per app: `usage-mean.txt`.

Excused, in every arm: a consistent hold that settles right (the promo test, five .rx Haiku apps; `probe-holds.mjs`) and
queued writes (three XState apps and one Exact app; `probe-serial.mjs`). One tester fault fixed: a `place-order` button
inside a hidden section counted as enabled (vanilla-haiku-6: 9 runs before, 0 of 20 after).

## Every failure, traced

None is a framework bug, in any arm.

- A cancel declined after another order was selected shows its error beside that other order: .rx Haiku 2, 3, 5, 6; Exact
  Haiku 2, 6; Effect UI Haiku 3; XState Haiku 5. The error is cleared on selection but written later without checking, or
  storing, which order it is about.
- `change-error` isn't shown on the orders page: .rx Haiku 2, 3; XState Haiku 5; plain JS Haiku 6. The brief says "on
  whichever page is open".
- The reorder button is disabled while a cart change is out: .rx Haiku 1.
- The four totals are hidden while the cart is empty: XState Haiku 3 (one cause, six runs).
- Exact Haiku 4 never built: its agent stopped without a report and never ran the checks.

## What the .rx agents ran into

- All six Opus agents avoided `guess` for the cart and kept a list of unanswered changes over the server's last cart.
  Reason given: overlapping guesses wait for each other, and the brief wants a decline to show as it arrives. The Haiku
  agents used `guess`.
- Solid bug, worked around by rx-opus-1, so in no score: `solid/count-stuck-after-load.md` (since 2.0.5).
- .rx: `c ? (await f() catch (e) => alt) : x` passes `check` and then fails the build ("not lowered yet"). Without the
  `catch`, or outside a `? :`, it builds.
- .rx: `x == null` is strict, so it is false for the `undefined` that `list.find(...)` gives (rx-opus-3 sent a quantity of
  `null`, rx-opus-5 noticed it).
- .rx: the parser refuses `typeof`, a leading `|` in a union, and an inline function type on an action's parameter.

`score.py` needs this folder's `grades/` and `probes/`.
