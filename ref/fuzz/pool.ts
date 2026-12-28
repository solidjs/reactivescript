// One replay worker (fuzz/worker.ts) with a time limit: a replay that does not finish in time is reported as a hang and
// the worker is replaced.
import { Worker } from "node:worker_threads";
import type { Step, Trace } from "./drive.ts";

let w: Worker | null = null;
const fresh = () => new Worker(new URL("./worker.ts", import.meta.url), { execArgv: process.execArgv, stdout: true, stderr: true });
export function replayIn(program: string, trail: Step[], ms = 8000): Promise<Trace | "hang"> {
  w ??= fresh();
  const me = w;
  return new Promise(res => {
    const timer = setTimeout(() => { me.removeAllListeners("message"); me.terminate(); if (w === me) w = null; res("hang"); }, ms);
    me.once("message", (t: Trace) => { clearTimeout(timer); res(t); });
    me.postMessage({ program, trail, handlers: trail.filter(s => s.k === "handler").map(s => (s as { src: string }).src) });
  });
}
export function closePool() { w?.terminate(); w = null; }
