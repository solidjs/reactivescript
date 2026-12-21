# Loading `on` reveals its content with empty text while the key switch is still held

On main (3ac4e7b61). jsdom repro: `loading-on-shows-blank-content-while-held.spec.tsx` (vitest, packages/web/test).

## Setup

- Two keyed `createOptimisticStore`s (To do and Done), each over an async `createSignal` with `loadingValue: null`.
- A `sel` signal. The detail is a `Show` over the selected card, which it finds in To do or through a memo over Done's index.
- Inside that `Show`: `<Loading on={sel()}>` around `{list().length} items`, where `list` is `createSignal(() => ask("list:" + sel()))`.
- Actions: reorder (guess on To do, await, refresh both columns) and add (guess on To do, await, refresh To do).

## Steps

1. Select #1.
2. Several overlapping reorders and an add are started; one of them is answered, so both columns are re-asked.
3. A last reorder is started. While it is out, select #5, a card in Done.
   The switch is held, so the detail keeps "#1 Write spec / loading checklist". That's fine.
4. Everything else answers, including that reorder. Its re-asks of both columns are still out, and the detail still holds. That's fine too.
5. #5's checklist (`list:5`) answers.

## Expected

The detail keeps the held frame ("#1 … loading checklist") until the columns answer, then shows "#5 Kickoff 3 items".

## Actual

The detail shows "#1 Write spec items". The `Loading` has dropped its fallback and shows its children, but the count's text is empty. Once the column re-asks land, it shows "#5 Kickoff 3 items".

## How we found it

ReactiveScript eval round 20, board-rx-haiku-5, limit fuzz seed 4. The app's checklist shows "0/0 done" under a held heading for #1. In the app (rx `fmt`) the empty slot reads as 0.
