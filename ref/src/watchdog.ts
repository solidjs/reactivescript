// A time limit for the scenario runners. A program that loops inside Solid never yields, so no timer on the main thread
// can stop it: a worker thread watches a heartbeat in shared memory and, when the label it last saw has not changed for
// `ms`, prints which scenario hung and kills the process. Each runner calls `beat(label)` as it starts a table.
import { Worker } from "node:worker_threads";

const enc = new TextEncoder();

export function watchdog(ms = Number(process.env.RX_TIME_LIMIT ?? 30000)): (label: string) => void {
  const shared = new SharedArrayBuffer(4 + 4 + 1024);
  const seq = new Int32Array(shared, 0, 2);   // [0]: beat count, [1]: label length
  const label = new Uint8Array(shared, 8);
  const worker = new Worker(`
    const { workerData } = require("node:worker_threads");
    const { writeSync } = require("node:fs");
    const seq = new Int32Array(workerData.shared, 0, 2), label = new Uint8Array(workerData.shared, 8);
    let last = -1, since = Date.now();
    setInterval(() => {
      const n = Atomics.load(seq, 0);
      if (n !== last) { last = n; since = Date.now(); return; }
      if (n === 0 || Date.now() - since < workerData.ms) return;
      const name = new TextDecoder().decode(label.slice(0, Atomics.load(seq, 1)));
      writeSync(2, "FAIL " + name + ": no progress in " + workerData.ms / 1000 + " s (a hang)\\n");
      process.kill(workerData.pid, "SIGKILL");
    }, 250);
  `, { eval: true, workerData: { shared, ms, pid: process.pid } });
  worker.unref();
  return (name: string) => {
    const bytes = enc.encode(name).slice(0, label.length);
    label.set(bytes); Atomics.store(seq, 1, bytes.length); Atomics.add(seq, 0, 1);
  };
}
