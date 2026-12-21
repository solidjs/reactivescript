import { fetchItem, search } from "./api.js";
import type { Hit, Item } from "./api.js";
import { button, errMsg, h, textInput } from "./dom.js";

export type HelpStart = { query: string; hit: Hit };

type ItemState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; value: Item }
  | { kind: "notfound"; id: number }
  | { kind: "error"; id: number; error: string };

export function mountHelp(host: HTMLElement, start: HelpStart | null): () => void {
  let alive = true;
  let searchSeq = 0;
  let itemSeq = 0;
  let hits: Hit[] = [];
  let resultsStatus = "";
  let selectedId: number | null = null;
  let itemState: ItemState = { kind: "idle" };

  const queryInput = textInput("query", "Search help");
  const resultsStatusEl = h("p", { class: "status" });
  const hitsUl = h("ul", { class: "hits" });
  const resultsEl = h("section", { "data-testid": "results", class: "results" }, resultsStatusEl, hitsUl);
  const itemEl = h("section", { "data-testid": "item", class: "item" });

  queryInput.addEventListener("input", () => runSearch(queryInput.value));

  function renderResults(): void {
    resultsStatusEl.textContent = resultsStatus;
    hitsUl.replaceChildren(
      ...hits.map((hit) => {
        const text = (hit.id === selectedId ? "> " : "") + hit.name;
        return h("li", {}, button("hit", text, () => selectHit(hit.id)));
      }),
    );
  }

  function renderItem(): void {
    const st = itemState;
    switch (st.kind) {
      case "idle":
        itemEl.replaceChildren("pick a result");
        break;
      case "loading":
        itemEl.replaceChildren("loading…");
        break;
      case "ready":
        itemEl.replaceChildren(h("h3", {}, st.value.name), h("p", {}, st.value.blurb));
        break;
      case "notfound":
        itemEl.replaceChildren(`item ${st.id} not found`);
        break;
      case "error":
        itemEl.replaceChildren(`failed: ${st.error}`, " ", button("retry-item", "retry", () => selectHit(st.id)));
        break;
    }
  }

  function runSearch(q: string): void {
    const seq = ++searchSeq;
    if (q.length === 0) {
      hits = [];
      resultsStatus = "";
      renderResults();
      return;
    }
    if (q.length === 1) {
      hits = [];
      resultsStatus = `too short: ${q}`;
      renderResults();
      return;
    }
    resultsStatus = "searching…";
    renderResults();
    search(q).then(
      (found) => {
        if (!alive || seq !== searchSeq) return;
        hits = found;
        resultsStatus = `${found.length} results for ${q}`;
        renderResults();
      },
      (e: unknown) => {
        if (!alive || seq !== searchSeq) return;
        hits = [];
        resultsStatus = `search failed: ${errMsg(e)}`;
        renderResults();
      },
    );
  }

  function selectHit(id: number): void {
    selectedId = id;
    renderResults();
    const seq = ++itemSeq;
    itemState = { kind: "loading" };
    renderItem();
    fetchItem(id).then(
      (found) => {
        if (!alive || seq !== itemSeq) return;
        itemState = found === null ? { kind: "notfound", id } : { kind: "ready", value: found };
        renderItem();
      },
      (e: unknown) => {
        if (!alive || seq !== itemSeq) return;
        itemState = { kind: "error", id, error: errMsg(e) };
        renderItem();
      },
    );
  }

  host.replaceChildren(h("h2", {}, "Help"), h("label", {}, "Search ", queryInput), resultsEl, itemEl);
  renderResults();
  renderItem();

  if (start !== null) {
    queryInput.value = start.query;
    runSearch(start.query);
    selectHit(start.hit.id);
  }

  return () => {
    alive = false;
  };
}
