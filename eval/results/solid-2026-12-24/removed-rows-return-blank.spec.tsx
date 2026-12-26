/**
 * @vitest-environment jsdom
 */
import { expect, test } from "vitest";
import { action, createOptimistic, createSignal, flush, For, onSettled, refresh } from "solid-js";
import { render } from "@solidjs/web";

const tick = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r));
    flush();
  }
};

for (const order of [[1, 2], [2, 1]])
  test(`closed rows stay out of the list when another one is closed (answers: ${order})`, async () => {
    const waits: Record<string, (v?: any) => void> = {};
    const ask = (key: string) => new Promise<any>(r => (waits[key] = r));
    const land = (key: string, value?: any) => (waits[key](value), tick());
    let close!: (id: number) => void;
    function App() {
      const [answer] = createSignal<any>(() => ask("list"));
      const [rows, setRows] = createOptimistic<{ id: number }[]>(() => answer());
      close = action(function* (id: number) {
        setRows(list => list.filter(r => r.id !== id));
        yield ask("close " + id);
        onSettled(() => {
          refresh(answer);
        });
      });
      return <For each={rows()}>{row => <p>row {row.id}</p>}</For>;
    }
    const el = document.createElement("div");
    render(() => <App />, el);
    const shown = () => [...el.querySelectorAll("p")].map(p => p.textContent || "(blank)");

    await tick();
    await land("list", [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
    close(1);
    await tick();
    close(2);
    await tick();
    expect(shown()).toEqual(["row 3", "row 4"]);
    for (const id of order) await land("close " + id); // both accepted, the list is asked for again
    expect(shown()).toEqual(["row 3", "row 4"]);
    close(3);
    await tick();
    expect(shown()).toEqual(["row 4"]);
  });
