import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { prompt } from "./bench.mjs";
import { plan, replay } from "./pilot.mjs";

test("a frozen pilot is balanced, reproducible and never overwrites answers", t => {
  const dir = mkdtempSync(join(tmpdir(), "rx-micro-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const root = join(dir, "run");
  const trials = plan(root, 2, "seed");
  assert.equal(new Set(trials.map(t => t.id)).size, 16);
  assert.deepEqual(trials, plan(join(dir, "again"), 2, "seed"));
  for (const { id, task, condition } of trials) {
    assert.equal(readFileSync(join(root, id, "prompt.txt"), "utf8"), prompt(task, condition) + "\n");
  }
  assert.throws(() => plan(root, 1, "seed"), { code: "EEXIST" });
  assert.ok(replay(root).summary.every(row => row.missing === 2));
});

test("replay counts absent, empty, repaired and no longer eligible attempts separately", t => {
  const dir = mkdtempSync(join(tmpdir(), "rx-micro-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const root = join(dir, "run");
  plan(root, 5, "seed");
  const write = (i, name, body) => writeFileSync(join(root, i + "-held-bare", name + ".rx"), body);
  const good = "let n = latest seq + 1; seq := n; add(n)";
  write(1, "first", "let n = seq + 1; seq := n; add(n)");
  write(1, "repair", good);
  write(2, "first", "");
  write(3, "first", "let =");
  write(4, "first", good);
  write(4, "repair", good);
  const report = replay(root);
  assert.deepEqual(report.summary.find(r => r.task === "held" && r.condition === "bare"), {
    task: "held", condition: "bare", missing: 1, pass: 1, wrong: 1, runtime: 0, parse: 1, refused: 1,
    diagnostics: { STALE_NEXT_READ: 1 }, eligible: 2, missingRepair: 1, recovered: 1, unusedRepair: 1,
  });
  assert.deepEqual(replay(root), report);
});
