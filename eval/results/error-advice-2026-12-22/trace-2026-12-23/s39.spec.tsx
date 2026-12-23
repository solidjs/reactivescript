/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { Show, Loading, action, createMemo, createSignal, flush, latest } from "solid-js";
import { render } from "@solidjs/web";
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

for (const order of ["latest first", "n0 first"]) for (const kind of ["async memo", "promise memo"])
test(`a fresh Loading shows the answer once it lands: ${order}, ${kind}`, async () => {
  const waits: Record<string, (v?: any) => void> = {}; const ask = (k: string) => new Promise<any>(r => (waits[k] = r));
  let bump: any, mountIt: any;
  const el = document.body.appendChild(document.createElement("div"));
  render(() => {
    const [s, setS] = createSignal(0), [mounted, setMounted] = createSignal(false);
    const n0 = createMemo(kind === "async memo" ? async () => ask("n:" + latest(s)) : () => ask("n:" + latest(s)));
    bump = action(function* () { setS(1); yield ask("hold"); }); mountIt = () => setMounted(true);
    return <><b>{mounted() ? "on" : "off"}</b> <Show when={mounted()}><Loading fallback="loading"><p>{order === "n0 first" ? `[${n0()}, ${latest(s)}]` : `[${latest(s)}, ${n0()}]`}</p></Loading></Show></>;
  }, el);
  await tick(); bump(); await tick(); expect(el.textContent).toBe("off ");
  mountIt(); await tick(); expect(el.textContent).toBe("on loading");
  waits["n:1"](1); await tick();
  expect(el.textContent).toBe("on [1, 1]");
});
