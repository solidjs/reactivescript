import { test, expect } from "vitest";
const S: any = await import(/* @vite-ignore */ process.env.DIST ?? "../src/index.js");
const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); S.flush(); } };
const { action, createMemo, createOptimistic, createOptimisticStore, createRenderEffect, createRoot, createSignal, createStore } = S;

test("two overlapping guesses on a nested field: readers of the nested object re-run each other forever", async () => {
  const waits: any = {}; const ask = (k: string) => new Promise<any>(r => (waits[k] = r));
  let rename: any, runs = 0; const seen: any = {};
  const count = (v: any) => { if (++runs > 500) throw new Error("render effects ran 500 times"); return v; };
  createRoot(() => {
    const [truth, setTruth] = createStore({ issue: { title: "Old", body: "b" } });
    const [view, setView] = createOptimisticStore(() => truth, {});
    createRenderEffect(() => count(view.issue?.title), (v: any) => { seen.title = v; });
    createRenderEffect(() => count(view.issue?.body), (v: any) => { seen.body = v; });
    rename = action(function* (title: string) {
      setView((d: any) => { d.issue.title = title; });
      yield ask(title);
      setTruth((d: any) => { d.issue = { ...d.issue, title }; });
    });
  });
  await tick(); rename("A"); await tick(); rename("B"); await tick();
  waits.A(); await tick(); waits.B(); await tick();
  expect(runs).toBeLessThan(50);
  expect(seen).toEqual({ title: "B", body: "b" });
});

test("an accepted write shows the old value while another action's guess on the list is out", async () => {
  const waits: any = {}; const ask = (k: string) => new Promise<any>(r => (waits[k] = r));
  let assign: any, close: any, seen = "";
  createRoot(() => {
    const [truth, setTruth] = createStore([{ id: 1, who: "-" }, { id: 2, who: "-" }], undefined, { key: "id" });
    const [view, setView] = createOptimisticStore(() => truth, [], { key: "id" });
    createRenderEffect(() => view.map((x: any) => `${x.id}:${x.who}`).join(" "), (v: string) => { seen = v; });
    assign = action(function* (id: number, who: string) {
      setView((d: any) => { d.find((x: any) => x.id === id).who = who; });
      yield ask("assign");
      setTruth((rs: any) => rs.map((x: any) => (x.id === id ? { ...x, who } : x)));
    });
    close = action(function* (id: number) { setView((rs: any) => rs.filter((x: any) => x.id !== id)); yield ask("close"); });
  });
  await tick(); assign(1, "ann"); await tick(); close(2); await tick(); expect(seen).toBe("1:ann");
  waits.assign(); await tick(); expect(seen).toBe("1:ann");
});

test("a memo in content still on screen misses a guess while its replacement loads", async () => {
  const waits: any = {}; const ask = (k: string) => new Promise<any>(r => (waits[k] = r));
  let bump: any, setPage: any; const seen: any = {};
  createRoot(() => {
    const [n, setN] = createOptimistic(0); const [page, sp] = createSignal("a"); setPage = sp;
    const info = createMemo(() => ask(page()));
    createRenderEffect(createMemo(() => {
      const id = page();
      createRenderEffect(createMemo(() => n()), (v: any) => { seen[id] = v; });
    }), () => {});
    createRenderEffect(info, (v: any) => { seen.info = v; });
    createRenderEffect(n, (v: any) => { seen.head = v; });
    bump = action(function* () { setN(1); yield ask("bump"); });
  });
  await tick(); waits.a("A"); await tick(); setPage("b"); await tick();
  expect([seen.a, seen.head, seen.info]).toEqual([0, 0, "A"]);
  bump(); await tick();
  expect([seen.a, seen.head, seen.info]).toEqual([1, 1, "A"]);
});
