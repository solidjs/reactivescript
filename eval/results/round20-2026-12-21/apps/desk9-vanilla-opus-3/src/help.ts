import * as api from "./api.js";
import type { Hit, Item } from "./api.js";
import { activatable, fill, h, message } from "./dom.js";
import type { HelpInit } from "./issues.js";

type ItemState =
  | { s: "none" }
  | { s: "loading" }
  | { s: "ok"; item: Item }
  | { s: "missing" }
  | { s: "error"; msg: string };

export function mountHelp(container: HTMLElement, init?: HelpInit): () => void {
  let alive = true;
  let query = "";
  let searchReq = 0;
  /** the results on screen, if any */
  let shown: { q: string; hits: Hit[] } | null = null;
  let searching = false;
  let searchError: string | null = null;

  let selectedId: number | null = null;
  let item: ItemState = { s: "none" };
  let itemReq = 0;

  const queryInput = h("input", { testid: "query" });
  queryInput.type = "search";
  queryInput.placeholder = "search help";
  queryInput.setAttribute("aria-label", "Search help");
  queryInput.addEventListener("input", () => setQuery(queryInput.value));
  const resultsEl = h("div", { testid: "results", cls: "results" });
  resultsEl.setAttribute("aria-live", "polite");
  const itemEl = h("section", { testid: "item", cls: "item" });

  fill(
    container,
    h("div", { cls: "help" },
      h("div", { cls: "bar" }, queryInput),
      h("div", { cls: "columns" }, h("div", { cls: "col" }, resultsEl), itemEl),
    ),
  );

  function setQuery(q: string) {
    if (q === query) return;
    query = q;
    const req = ++searchReq;
    searchError = null;
    if (q.length < 2) {
      searching = false;
      shown = null;
      render();
      return;
    }
    searching = true;
    render();
    api.search(q).then(
      hits => {
        if (!alive || req !== searchReq) return;
        searching = false;
        shown = { q, hits };
        render();
      },
      err => {
        if (!alive || req !== searchReq) return;
        searching = false;
        shown = null;
        searchError = message(err);
        render();
      },
    );
  }

  function select(id: number) {
    if (selectedId === id && item.s !== "error") return;
    selectedId = id;
    loadItem();
  }

  function loadItem() {
    if (selectedId === null) return;
    const id = selectedId;
    const req = ++itemReq;
    item = { s: "loading" };
    render();
    api.fetchItem(id).then(
      it => {
        if (!alive || req !== itemReq) return;
        item = it ? { s: "ok", item: it } : { s: "missing" };
        render();
      },
      err => {
        if (!alive || req !== itemReq) return;
        item = { s: "error", msg: message(err) };
        render();
      },
    );
  }

  function renderResults() {
    if (query.length === 0) return fill(resultsEl);
    if (query.length < 2) return fill(resultsEl, h("div", { cls: "muted", text: `too short: ${query}` }));
    if (searchError !== null) return fill(resultsEl, h("div", { cls: "error", text: `search failed: ${searchError}` }));
    const parts: Node[] = [];
    if (searching) parts.push(h("div", { cls: "muted", text: "searching…" }));
    if (shown) {
      parts.push(h("div", { text: `${shown.hits.length} results for ${shown.q}` }));
      parts.push(
        h("ul", { cls: "hits" },
          ...shown.hits.map(hit => {
            const li = h("li", { testid: "hit", text: selectedId === hit.id ? `> ${hit.name}` : hit.name });
            if (selectedId === hit.id) li.setAttribute("aria-current", "true");
            activatable(li, () => select(hit.id));
            return li;
          }),
        ),
      );
    }
    fill(resultsEl, ...parts);
  }

  function renderItem() {
    const id = selectedId;
    switch (item.s) {
      case "none":
        return fill(itemEl, h("div", { cls: "muted", text: "pick a result" }));
      case "loading":
        return fill(itemEl, "loading…");
      case "missing":
        return fill(itemEl, h("div", { cls: "error", text: `item ${id} not found` }));
      case "error":
        return fill(
          itemEl,
          h("div", { cls: "error", text: `failed: ${item.msg}` }),
          h("button", { testid: "retry-item", text: "retry", onClick: loadItem }),
        );
      case "ok":
        return fill(itemEl, h("h3", { text: item.item.name }), h("p", { text: item.item.blurb }));
    }
  }

  function render() {
    if (!alive) return;
    renderResults();
    renderItem();
  }

  if (init) {
    query = init.query;
    queryInput.value = init.query;
    shown = { q: init.query, hits: init.hits };
    selectedId = init.selectedId;
    loadItem();
  }
  render();

  return () => {
    alive = false;
  };
}
