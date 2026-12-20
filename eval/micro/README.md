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
node pilot.test.mjs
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

Freeze the commit, model, sampling settings, repeats and output limit. Use one
new directory per model and configuration. The planner crosses all four tasks
with both conditions, shuffles them deterministically using the seed and saves
the order in `plan.json`. One repeat costs eight calls plus up to eight repairs.
The guided prompt appends the same short rule card to every task.

```sh
node pilot.mjs plan /tmp/rx-pilot 1 seed-1
```

The planner refuses to overwrite a directory. For each trial in plan order:

1. Start a fresh author session with only the contents of that trial's
   `prompt.txt`. Disable tools and repo access. Save the exact response as
   `first.rx` beside the prompt. Record the model, settings, timing, token
   usage and any timeout or author error alongside the files.
2. Run `node bench.mjs feedback TASK CONDITION PATH/first.rx` outside the
   author session, using the task and condition from the plan. On `parse` or
   `refused`, send the JSON back once in that session and ask for the replacement
   body only. Save it as `repair.rx`. Stop immediately on `accepted`.
   Keep the scores and reference answers hidden.

Score the directory at any point, including before all responses arrive:

```sh
node pilot.mjs score /tmp/rx-pilot > /tmp/rx-pilot/scores.json
```

The report includes each trial and counts per task and condition. Separate
first-attempt syntax errors (`parse`), checker refusals (`refused`, with
diagnostics counted once per code per trial), accepted failures (`wrong`
or `runtime`) and passes. An absent response is `missing`. An empty file is
an attempted empty handler. Report `recovered / eligible` for one-repair
success, including syntax failures in the denominator and showing
`missingRepair` separately.

To measure a checker change, run the same score command from the new checkout
with a different output filename. A saved repair becomes `unusedRepair` if
the first attempt now passes checking or is absent. A newly refused answer
may lack a repair. Replaying old responses measures how the checker treats
fixed code. Only fresh trials can measure how authors respond to new guidance.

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
