// Run from the evaluator's checkout. Only prompt and feedback go to the author.
import { readFileSync } from "node:fs";
import { parseProgram, parseStmts, ParseError } from "../../ref/src/parse.ts";
import { CheckError, Runtime } from "../../ref/src/runtime.ts";

const counter = `export default component App() {
  source count := 0
  source seen := 0
  <button onClick={() => { BODY }}>{count} {seen}</button>
}`;

const cards = `export default component App() {
  source seq := 0
  source cards = await fetch("cards") -> ""
  action add(id: number) {
    guess cards := v => v + "/" + str(id)
    let r = await fetch("add" + str(id)) catch (e) => ""
    cards := v => v + "/" + str(id)
  }
  errored fallback(e) { <p>error</p> } {
    <button onClick={() => { BODY }}>{seq}:{cards}</button>
  }
}`;

const tasks = {
  receipt: [counter, "increment count by one and store the new count in seen."],
  previous: [counter, "increment count by one and store the previous count in seen."],
  held: [cards, "Keep the displayed seq unchanged until all overlapping adds settle, then show the last ID."],
  immediate: [cards, "Show the new seq by the end of each click, even while adds are pending."],
};

export const taskNames = Object.keys(tasks);

const guide = `Reads in a handler see committed values, even after a write in that handler.
Use a local for a value you need twice. Writes in a handler calling an action
wait with that action. latest x includes earlier pending writes to x.
onFlush(() => { x := n }) gives the write its own instant after this one.`;

export function prompt(task, condition) {
  const [program, goal] = tasks[task];
  const request = program === cards
    ? "After cards loads, call add once per click with consecutive IDs starting at 1. Clicks can overlap. Store the last ID in seq. "
    : "On each click, ";
  return `Replace BODY in this ReactiveScript component. Return only statements, no fences.
${request}${goal}
${program}
${condition === "guided" ? guide : ""}`;
}

// Check the very same body as an event handler before driving it like ref/run.ts.
function prepare(task, body) {
  const handler = parseStmts(body);
  const program = parseProgram(tasks[task][0].replace("BODY", () => "\n" + body + "\n"));
  return { rt: new Runtime(program), handler };
}

function diagnostic(error) {
  if (error instanceof ParseError) return { status: "parse", message: error.message };
  if (error instanceof CheckError) return { status: "refused", message: error.message, codes: error.diagnostics.map(d => d.code) };
  throw error;
}

export function feedback(task, body) {
  try { prepare(task, body); }
  catch (error) { return diagnostic(error); }
  return { status: "accepted" };
}

function traces(task) {
  if (tasks[task][0] === counter) {
    return [[["mount", "0 0"], ...[1, 2, 3].map(n => ["click", n + " " + (task === "receipt" ? n : n - 1)])]];
  }
  const held = task === "held";
  const start = [["mount", "0:"], ["cards", "0:a"], ["click", held ? "0:a/1" : "1:a/1"]];
  // add appends on settlement, so the final suffix follows reply order.
  return [
    [...start, ["add1", "1:a/1"], ["click", held ? "1:a/1/2" : "2:a/1/2"], ["add2", "2:a/1/2"]],
    ...["add1", "add2"].map(first => {
      const pending = held ? "0:a/1/2" : "2:a/1/2";
      const last = first === "add1" ? ["add2", "2:a/1/2"] : ["add1", "2:a/2/1"];
      return [...start, ["click", pending], [first, pending], last];
    }),
  ];
}

export function grade(task, body) {
  for (const [trace, steps] of traces(task).entries()) {
    let state;
    try { state = prepare(task, body); }
    catch (error) { return diagnostic(error); }
    const { rt, handler } = state;
    for (const [step, [event, expected]] of steps.entries()) {
      try {
        const frames = event === "mount" ? rt.step([]) : event === "click" ? rt.handler(handler)
          : rt.land(JSON.stringify(event), event === "cards" ? "a" : "");
        // Immediate writes can flush after a click. A held seq must never
        // flash a different value in an intermediate instant.
        if (task === "held") {
          const early = frames.find(f => f.frame.split(":")[0] !== expected.split(":")[0]);
          if (early) return { status: "wrong", trace, step, event, expected, actual: early.frame };
        }
        const actual = frames.at(-1)?.frame;
        if (actual !== expected) return { status: "wrong", trace, step, event, expected, actual };
      } catch (error) {
        return { status: "runtime", trace, step, event, message: error.message };
      }
    }
  }
  return { status: "pass" };
}

export function score(task, condition, first, repair) {
  const initial = grade(task, first);
  const result = { task, condition, initial };
  if (repair !== undefined) {
    if (!["parse", "refused"].includes(initial.status)) throw Error("Only a rejected attempt gets a repair");
    result.repair = grade(task, repair);
  }
  return result;
}

if (import.meta.main) {
  const [mode, task, condition, ...files] = process.argv.slice(2);
  const sizes = { prompt: [0], feedback: [1], score: [1, 2] };
  if (!Object.hasOwn(tasks, task) || !["guided", "bare"].includes(condition) || !sizes[mode]?.includes(files.length)) {
    console.error("node bench.mjs prompt|feedback|score receipt|previous|held|immediate bare|guided [first.rx [repair.rx]]");
    process.exitCode = 2;
  } else {
    const attempts = files.map(path => readFileSync(path, "utf8"));
    if (mode === "prompt") console.log(prompt(task, condition));
    else console.log(JSON.stringify(mode === "feedback" ? feedback(task, attempts[0]) : score(task, condition, ...attempts)));
  }
}
