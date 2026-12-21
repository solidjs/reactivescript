// One directory per model/configuration. No model calls or credentials.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { grade, prompt, taskNames } from "./bench.mjs";

export function plan(root, repeats, seed) {
  if (!Number.isSafeInteger(repeats) || repeats < 1 || !seed) throw Error("Supply positive repeats and a seed");
  const trials = [];
  for (let repeat = 1; repeat <= repeats; repeat++) {
    for (const task of taskNames) {
      for (const condition of ["bare", "guided"]) {
        const id = [repeat, task, condition].join("-");
        trials.push({ id, task, condition, repeat });
      }
    }
  }
  // Stable shuffle across Node versions. Save the order so replays never regenerate it.
  const key = t => createHash("sha256").update(seed + "/" + t.id).digest();
  trials.sort((a, b) => key(a).compare(key(b)));
  mkdirSync(root);
  for (const { id, task, condition } of trials) {
    mkdirSync(join(root, id));
    writeFileSync(join(root, id, "prompt.txt"), prompt(task, condition) + "\n");
  }
  writeFileSync(join(root, "plan.json"), JSON.stringify({ seed, trials }, null, 2) + "\n");
  return trials;
}

function response(dir, name) {
  try { return readFileSync(join(dir, name), "utf8"); }
  catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

export function replay(root) {
  const { trials } = JSON.parse(readFileSync(join(root, "plan.json"), "utf8"));
  const groups = new Map();
  const results = trials.map(({ id, task, condition }) => {
    const key = task + "/" + condition;
    if (!groups.has(key)) groups.set(key, {
      task, condition, missing: 0, pass: 0, wrong: 0, runtime: 0, parse: 0, refused: 0,
      diagnostics: {}, eligible: 0, missingRepair: 0, recovered: 0, unusedRepair: 0,
    });
    const counts = groups.get(key);
    const dir = join(root, id);
    const first = response(dir, "first.rx");
    const repair = response(dir, "repair.rx");
    const initial = first === undefined ? { status: "missing" } : grade(task, first);
    counts[initial.status]++;
    for (const code of new Set(initial.codes)) {
      counts.diagnostics[code] = (counts.diagnostics[code] ?? 0) + 1;
    }
    const row = { id, initial };
    if (["parse", "refused"].includes(initial.status)) {
      counts.eligible++;
      if (repair === undefined) counts.missingRepair++;
      else {
        row.repair = grade(task, repair);
        if (row.repair.status === "pass") counts.recovered++;
      }
    } else if (repair !== undefined) {
      // A newer checker can accept a previously refused first attempt.
      counts.unusedRepair++;
      row.unusedRepair = true;
    }
    return row;
  });
  return { summary: [...groups.values()], results };
}

if (import.meta.main) {
  const [mode, root, repeats, seed] = process.argv.slice(2);
  if (mode === "plan" && root) console.log(JSON.stringify(plan(root, Number(repeats), seed)));
  else if (mode === "score" && root) console.log(JSON.stringify(replay(root), null, 2));
  else {
    console.error("node pilot.mjs plan DIR REPEATS SEED | score DIR");
    process.exitCode = 2;
  }
}
