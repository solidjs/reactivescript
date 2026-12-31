import { expect, test } from "vitest";
import {
  action,
  affects,
  createMemo,
  createProjection,
  createRenderEffect,
  createRoot,
  flush,
  isPending,
  refresh
} from "../src/index.js";

const wait = (ms = 0) => new Promise(r => setTimeout(r, ms));

// A list keyed by sku over a fetch. The first fetch fails; a retry declares the list (`affects`) and asks again
// (`refresh`). Readers of the list should see it pending until the second fetch answers, as they do when the list
// is a memo, or when the first fetch succeeded.
function setup(firstFails: boolean) {
  const answers: ((v: any) => void)[] = [];
  const fails: ((e: any) => void)[] = [];
  let src!: () => { sku: string }[];
  let rows!: { sku: string }[];
  const shown: boolean[] = [];
  createRoot(() => {
    src = createMemo(() => new Promise<{ sku: string }[]>((a, b) => { answers.push(a); fails.push(b); }));
    rows = createProjection(() => src(), [] as { sku: string }[], { key: "sku" });
  });
  return { answers, fails, src: () => src, rows: () => rows, shown, firstFails };
}

async function run(firstFails: boolean, target: "store" | "memo") {
  const s = setup(firstFails);
  flush();
  await wait();
  if (firstFails) s.fails[0](new Error("offline"));
  else s.answers[0]([{ sku: "a" }]);
  await wait();
  flush();
  // a reader mounted now, as an error fallback would be
  createRoot(() => createRenderEffect(() => isPending(() => s.rows().length), v => void s.shown.push(v)));
  flush();
  const retry = action(function* () {
    affects(target === "store" ? (s.rows() as any) : s.src());
    refresh(s.src());
  });
  retry();
  await wait();
  flush();
  return s;
}

test("control: affects on a projection whose fetch succeeded marks it pending", async () => {
  const s = await run(false, "store");
  expect(s.shown.at(-1)).toBe(true);
});

test("control: affects on the memo under a failed projection marks it pending", async () => {
  const s = await run(true, "memo");
  expect(s.shown.at(-1)).toBe(true);
});

test("affects on a projection whose fetch failed marks it pending until the retry answers", async () => {
  const s = await run(true, "store");
  expect(s.shown.at(-1)).toBe(true);
});
