// A replay in a worker thread (fuzz/shrink.ts, fuzz/run.ts), so a program that never settles — a synchronous loop in a
// runner — costs a timeout instead of the whole run.
import { parentPort } from "node:worker_threads";
import { drive, ready, type Step } from "./drive.ts";

parentPort!.on("message", async (m: { program: string; trail?: Step[]; handlers: string[]; seed?: number }) => {
  const trail = m.trail!;
  const t = await drive(m.program, (i, _o, last) => { const s = trail[i]; if (!s) return null; return s.k === "handler" && !ready(s.src, last) ? "skip" : s; }, m.handlers);
  parentPort!.postMessage(t);
});
