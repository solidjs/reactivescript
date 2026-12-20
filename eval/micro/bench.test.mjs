import assert from "node:assert/strict";
import test from "node:test";
import { feedback, grade, prompt, score } from "./bench.mjs";

const answers = {
  receipt: "let n = count + 1; count := n; seen := n",
  previous: "seen := count; count := count + 1",
  held: "let n = latest seq + 1; seq := n; add(n)",
  immediate: "let n = seq + 1; onFlush(() => { seq := n }); add(n)",
};

for (const [task, other] of [["receipt", "previous"], ["held", "immediate"]]) {
  test(task + " and " + other + " require different behavior", () => {
    for (const [a, b] of [[task, other], [other, task]]) {
      assert.equal(grade(a, answers[a]).status, "pass");
      assert.deepEqual(feedback(a, answers[b]), { status: "accepted" });
      assert.equal(grade(a, answers[b]).status, "wrong");
      assert.throws(() => score(a, "bare", answers[b], answers[a]), /rejected/);
    }
  });
}

test("both stale reads get targeted diagnostics and a single scored repair", () => {
  for (const [task, body, code] of [
    ["receipt", "count := count + 1; seen := count", "STALE_OWN_READ"],
    ["held", "let n = seq + 1; seq := n; add(n)", "STALE_NEXT_READ"],
  ]) {
    const { initial, repair } = score(task, "bare", body, answers[task]);
    assert.deepEqual(initial, feedback(task, body));
    assert.equal(initial.status, "refused");
    assert.deepEqual(initial.codes, [code]);
    assert.equal(repair.status, "pass");
  }
});

test("catch a handler that works until two clicks overlap", () => {
  const duplicate = grade("held", "let n = latest seq + 1; add(seq + 1); seq := n");
  assert.equal(duplicate.status, "wrong");
  assert.equal(duplicate.trace, 1);
});

test("separate syntax failures from accepted no-ops", () => {
  assert.equal(grade("receipt", "let =").status, "parse");
  assert.equal(grade("receipt", "").status, "wrong");
});

test("guidance only appends the rule card", () => {
  for (const task of Object.keys(answers)) {
    const bare = prompt(task, "bare");
    const guided = prompt(task, "guided");
    assert.ok(guided.startsWith(bare));
    assert.doesNotMatch(bare, /latest|onFlush/);
    assert.match(guided, /latest/);
  }
});
