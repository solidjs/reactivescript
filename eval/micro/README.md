# Can an agent implement a change in one handler?

Two pairs of tasks hold the component fixed and change one requirement. Each
answer is just the body of an onClick handler. This isolates two decisions
that an app score can hide. Which value does a read see? When should a
pending write become visible?

| Pair | Task | Requirement |
| --- | --- | --- |
| Counter | `receipt` | Keep the new count |
| Counter | `previous` | Keep the old count |
| Card IDs | `held` | Mint IDs immediately and display the count on settlement |
| Card IDs | `immediate` | Mint IDs and display the count on each click |

The fixtures adapt [S-infer-5](../../scenarios/S-infer-5.md),
[S-infer-8](../../scenarios/S-infer-8.md) and [S-infer-9](../../scenarios/S-infer-9.md).
The design draws on Exact’s [paired authoring study](https://github.com/expo/exact/blob/7acd2ba2/llp/1177.015-paired-authoring-tasks-for-reads-after-writes.research.md).
Here both conditions use the same checker. Only the guidance changes.

## Try it locally

Run from `eval/micro` with Node 24. No package install or model key is needed.
This example replays a refusal and a successful repair using local files.

```sh
node bench.test.mjs
node bench.mjs prompt held bare
dir=$(mktemp -d)
echo 'let n = seq + 1; seq := n; add(n)' > "$dir/first.rx"
echo 'let n = latest seq + 1; seq := n; add(n)' > "$dir/repair.rx"
node bench.mjs feedback held bare "$dir/first.rx"
node bench.mjs score held bare "$dir/first.rx" "$dir/repair.rx"
```

Expect `STALE_NEXT_READ` on the first attempt and `pass` on the repair.
For a single attempt, omit the repair file. Scores are one JSON object per
line. A completed grade exits successfully even when the answer fails.

## Run a pilot

1. Freeze the commit, model, sampling settings, repeats and output limit.
   Cross the four tasks with `bare` and `guided` for eight calls per repeat,
   plus at most eight repairs. Shuffle the order. The guided prompt appends
   the same short rule card to every task.
2. Start a fresh author session for each trial with only the stdout of
   `prompt TASK CONDITION`. Disable tools and repo access. Save the exact
   response as `first.rx`. Keep a directory per model, task, condition and
   repeat with the prompt, replies, timing and token usage.
3. Run `feedback TASK CONDITION first.rx` outside the author session. On
   `parse` or `refused`, send the JSON back once in that session and ask
   for the replacement body only. Save it as `repair.rx`. Stop immediately
   on `accepted`. Never show the author the output of `score`.
4. Run `score TASK CONDITION first.rx [repair.rx]` after the trial. Archive
   the result with its inputs. Track missing responses, timeouts and harness
   errors separately. Keep the original attempts to regrade future checkers.

Report counts by task, model and condition. For first attempts, separate
`parse`, checker `refused` (by diagnostic code), accepted failures (`wrong`
or `runtime`) and `pass`. Report one-repair passes over all first refusals
and missing repairs separately. A repair that only clears the checker still
has to pass the hidden behavior checks.

## What the score covers

The reference checker sees the full component. The interpreter runs the
submitted statements on three successive counter clicks, or on two adds in
three schedules (sequential, overlapping in order, overlapping in reverse).
It compares displayed text after each event including any flush. For
`held` it also checks the counter in intermediate frames. The card list
appends confirmed IDs in reply order, so the reversed run ends in `2:a/2/1`.
Each schedule starts with a fresh runtime.

These are bounded examples of handler behavior. They do not measure DOM
event wiring, the Rust compiler, arbitrary schedules or whole-app maintenance.
The files here contain the answers. Keep them on the evaluator side.
