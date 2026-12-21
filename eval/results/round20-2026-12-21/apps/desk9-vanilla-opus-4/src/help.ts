import * as api from "./api.js";
import type { Hit, Item } from "./api.js";
import { el, errorMessage, fill, input, type Page } from "./dom.js";

export interface HelpInit { query: string; hits: Hit[]; selectId: number }

type ItemState =
  | { status: "none" }
  | { status: "loading"; id: number }
  | { status: "ok"; item: Item }
  | { status: "notfound"; id: number }
  | { status: "error"; id: number; message: string };

export function mountHelp(init?: HelpInit): Page {
  let alive = true;
  let query = "";
  let searchReq = 0;
  let searching = false;
  let shown: { q: string; hits: Hit[] } | null = null;
  let searchError: string | null = null;
  let selected: number | null = null;
  let item: ItemState = { status: "none" };
  let itemReq = 0;

  const queryInput = input("query", "", v => setQuery(v), "Search help");
  const resultsBox = el("div", { testid: "results", className: "results" });
  resultsBox.setAttribute("aria-live", "polite");
  const itemBox = el("div", { testid: "item", className: "item" });
  const root = el("section", { className: "page help" }, el("label", {}, "Search ", queryInput), resultsBox, itemBox);

  function setQuery(raw: string): void {
    query = raw;
    const q = raw.trim();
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
      (e: unknown) => {
        if (!alive || req !== searchReq) return;
        searching = false;
        shown = null;
        searchError = errorMessage(e);
        render();
      },
    );
  }

  function pick(id: number): void {
    if (selected === id && item.status !== "error") return;
    selected = id;
    loadItem(id);
  }

  function loadItem(id: number): void {
    const req = ++itemReq;
    item = { status: "loading", id };
    render();
    api.fetchItem(id).then(
      it => {
        if (!alive || req !== itemReq) return;
        item = it ? { status: "ok", item: it } : { status: "notfound", id };
        render();
      },
      (e: unknown) => {
        if (!alive || req !== itemReq) return;
        item = { status: "error", id, message: errorMessage(e) };
        render();
      },
    );
  }

  function render(): void {
    const q = query.trim();
    if (!q) fill(resultsBox);
    else if (q.length < 2) fill(resultsBox, el("p", { text: `too short: ${q}` }));
    else if (searchError !== null) fill(resultsBox, el("p", { className: "error", text: `search failed: ${searchError}` }));
    else fill(resultsBox,
      searching ? el("p", { text: "searching…" }) : null,
      shown ? el("p", { text: `${shown.hits.length} results for ${shown.q}` }) : null,
      shown ? el("ul", {}, ...shown.hits.map(h => {
        const li = el("li", {
          testid: "hit",
          className: "hit" + (h.id === selected ? " selected" : ""),
          text: (h.id === selected ? "> " : "") + h.name,
          onClick: () => pick(h.id),
        });
        li.setAttribute("role", "button");
        li.tabIndex = 0;
        li.addEventListener("keydown", ev => { if (ev.key === "Enter") pick(h.id); });
        return li;
      })) : null,
    );

    if (item.status === "none") fill(itemBox, "pick a result");
    else if (item.status === "loading") fill(itemBox, "loading…");
    else if (item.status === "ok") fill(itemBox, el("h3", { text: item.item.name }), el("p", { text: item.item.blurb }));
    else if (item.status === "notfound") fill(itemBox, `item ${item.id} not found`);
    else {
      const id = item.id;
      fill(itemBox,
        el("p", { className: "error", text: `failed: ${item.message}` }),
        el("button", { testid: "retry-item", text: "retry", onClick: () => loadItem(id) }),
      );
    }
  }

  if (init) {
    queryInput.value = init.query;
    setQuery(init.query);
    if (init.query.trim().length >= 2) shown = { q: init.query.trim(), hits: init.hits };
    selected = init.selectId;
    loadItem(init.selectId);
  } else {
    render();
  }

  return { root, dispose() { alive = false; } };
}
