import * as api from "./api.js";
import type { Hit, Item } from "./api.js";
import { h, input, errMsg, type Page } from "./dom.js";

export interface HelpSeed { query: string; hits: Hit[]; selected: number }

type Results =
  | { status: "empty" }
  | { status: "short"; q: string }
  | { status: "searching"; prev: { q: string; hits: Hit[] } | null }
  | { status: "ok"; q: string; hits: Hit[] }
  | { status: "error"; message: string };

type ItemState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ok"; item: Item | null }
  | { status: "error"; message: string };

export function helpPage(seed?: HelpSeed): Page {
  let alive = true;
  let results: Results = { status: "empty" };
  let searchToken = 0;
  let selected: number | null = null;
  let item: ItemState = { status: "none" };
  let itemToken = 0;

  const queryInput = input("query", "", v => onQuery(v));
  const resultsEl = h("div", { testid: "results" });
  const itemEl = h("div", { testid: "item" });
  const root = h("div", { cls: "help" }, h("label", {}, "search ", queryInput), h("div", { cls: "cols" }, resultsEl, itemEl));

  function lastShown(): { q: string; hits: Hit[] } | null {
    if (results.status === "ok") return { q: results.q, hits: results.hits };
    if (results.status === "searching") return results.prev;
    return null;
  }

  function onQuery(q: string) {
    const token = ++searchToken;
    if (q.length === 0) { results = { status: "empty" }; render(); return; }
    if (q.length === 1) { results = { status: "short", q }; render(); return; }
    results = { status: "searching", prev: lastShown() };
    api.search(q).then(
      hits => { if (alive && token === searchToken) { results = { status: "ok", q, hits }; render(); } },
      e => { if (alive && token === searchToken) { results = { status: "error", message: errMsg(e) }; render(); } },
    );
    render();
  }

  function loadItem(id: number) {
    const token = ++itemToken;
    item = { status: "loading" };
    api.fetchItem(id).then(
      it => { if (alive && token === itemToken) { item = { status: "ok", item: it }; render(); } },
      e => { if (alive && token === itemToken) { item = { status: "error", message: errMsg(e) }; render(); } },
    );
  }

  function pick(id: number) {
    if (selected === id && item.status !== "error") return;
    selected = id;
    loadItem(id);
    render();
  }

  function renderHits(hits: Hit[]) {
    const ul = h("ul");
    for (const hit of hits) {
      ul.append(h("li", {
        testid: "hit", cls: hit.id === selected ? "selected" : "",
        text: hit.id === selected ? `> ${hit.name}` : hit.name,
        onClick: () => pick(hit.id),
      }));
    }
    return ul;
  }

  function render() {
    if (!alive) return;
    resultsEl.replaceChildren();
    switch (results.status) {
      case "empty": break;
      case "short": resultsEl.append(h("p", { text: `too short: ${results.q}` })); break;
      case "searching":
        resultsEl.append(h("p", { text: "searching…" }));
        if (results.prev) resultsEl.append(h("p", { text: `${results.prev.hits.length} results for ${results.prev.q}` }), renderHits(results.prev.hits));
        break;
      case "ok":
        resultsEl.append(h("p", { text: `${results.hits.length} results for ${results.q}` }), renderHits(results.hits));
        break;
      case "error": resultsEl.append(h("p", { text: `search failed: ${results.message}` })); break;
    }

    itemEl.replaceChildren();
    switch (item.status) {
      case "none": itemEl.append(h("p", { text: "pick a result" })); break;
      case "loading": itemEl.append(h("p", { text: "loading…" })); break;
      case "ok":
        if (item.item) itemEl.append(h("h2", { text: item.item.name }), h("p", { text: item.item.blurb }));
        else itemEl.append(h("p", { text: `item ${selected} not found` }));
        break;
      case "error": {
        const id = selected;
        itemEl.append(
          h("p", { text: `failed: ${item.message}` }),
          h("button", { testid: "retry-item", text: "retry", onClick: () => { if (id !== null) { loadItem(id); render(); } } }),
        );
        break;
      }
    }
  }

  if (seed) {
    queryInput.value = seed.query;
    results = seed.query.length >= 2 ? { status: "ok", q: seed.query, hits: seed.hits } : { status: "short", q: seed.query };
    selected = seed.selected;
    loadItem(seed.selected);
  }
  render();

  return { el: root, dispose() { alive = false; } };
}
