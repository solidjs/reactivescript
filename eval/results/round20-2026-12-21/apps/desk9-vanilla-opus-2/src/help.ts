import { search, fetchItem } from "./api.js";
import type { Hit, Item } from "./api";
import { h, replace, errMsg, charLength } from "./dom.js";

export type HelpStart = { query: string; hit: Hit; hits: Hit[] };

type Results =
  | { kind: "none" }
  | { kind: "short"; q: string }
  | { kind: "hits"; q: string; hits: Hit[] }
  | { kind: "error"; message: string };

type Pane =
  | { kind: "none" }
  | { kind: "loading"; id: number }
  | { kind: "item"; id: number; item: Item }
  | { kind: "missing"; id: number }
  | { kind: "error"; id: number; message: string };

export function mountHelp(host: HTMLElement, start?: HelpStart): () => void {
  let alive = true;
  let results: Results = { kind: "none" };
  let searching = false;
  let searchToken = 0;
  let selectedId: number | null = null;
  let pane: Pane = { kind: "none" };
  let itemToken = 0;

  const query = h("input", {
    type: "search",
    testid: "query",
    "aria-label": "Search help",
    placeholder: "Search help",
    autocomplete: "off",
  });
  const resultsEl = h("div", { testid: "results", "aria-live": "polite" });
  const itemEl = h("div", { testid: "item", "aria-live": "polite" });

  host.appendChild(
    h("div", { class: "help" }, h("div", { class: "controls" }, query), resultsEl, h("section", {}, itemEl)),
  );

  function renderResults() {
    const parts: (Node | string)[] = [];
    if (results.kind === "short") parts.push(h("p", {}, `too short: ${results.q}`));
    if (searching) parts.push(h("p", { class: "muted" }, "searching…"));
    if (results.kind === "error") parts.push(h("p", { class: "error" }, `search failed: ${results.message}`));
    if (results.kind === "hits") {
      parts.push(h("p", {}, `${results.hits.length} results for ${results.q}`));
      const ul = h("ul");
      for (const hit of results.hits) {
        const sel = hit.id === selectedId;
        const li = h(
          "li",
          {
            testid: "hit",
            class: sel ? "hit selected" : "hit",
            tabindex: "0",
            role: "button",
            "aria-pressed": String(sel),
          },
          sel ? `> ${hit.name}` : hit.name,
        );
        li.addEventListener("click", () => selectHit(hit.id));
        li.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            selectHit(hit.id);
          }
        });
        ul.appendChild(li);
      }
      parts.push(ul);
    }
    replace(resultsEl, ...parts);
  }

  function renderPane() {
    switch (pane.kind) {
      case "none":
        replace(itemEl, h("p", { class: "muted" }, "pick a result"));
        break;
      case "loading":
        replace(itemEl, h("p", { class: "muted" }, "loading…"));
        break;
      case "item":
        replace(itemEl, h("h3", {}, pane.item.name), h("p", {}, pane.item.blurb));
        break;
      case "missing":
        replace(itemEl, h("p", { class: "error" }, `item ${pane.id} not found`));
        break;
      case "error": {
        const id = pane.id;
        replace(
          itemEl,
          h("p", { class: "error" }, `failed: ${pane.message}`),
          h("button", { type: "button", testid: "retry-item", onclick: () => loadItem(id) }, "retry"),
        );
        break;
      }
    }
  }

  function runQuery(q: string) {
    const token = ++searchToken;
    if (q === "") {
      searching = false;
      results = { kind: "none" };
      renderResults();
      return;
    }
    if (charLength(q) < 2) {
      searching = false;
      results = { kind: "short", q };
      renderResults();
      return;
    }
    if (results.kind !== "hits") results = { kind: "none" };
    searching = true;
    renderResults();
    search(q).then(
      hits => {
        if (!alive || token !== searchToken) return;
        searching = false;
        results = { kind: "hits", q, hits };
        renderResults();
      },
      e => {
        if (!alive || token !== searchToken) return;
        searching = false;
        results = { kind: "error", message: errMsg(e) };
        renderResults();
      },
    );
  }

  function loadItem(id: number) {
    const token = ++itemToken;
    pane = { kind: "loading", id };
    renderPane();
    fetchItem(id).then(
      item => {
        if (!alive || token !== itemToken) return;
        pane = item ? { kind: "item", id, item } : { kind: "missing", id };
        renderPane();
      },
      e => {
        if (!alive || token !== itemToken) return;
        pane = { kind: "error", id, message: errMsg(e) };
        renderPane();
      },
    );
  }

  function selectHit(id: number) {
    if (selectedId === id && pane.kind !== "error") return;
    selectedId = id;
    renderResults();
    loadItem(id);
  }

  query.addEventListener("input", () => runQuery(query.value));

  if (start) {
    query.value = start.query;
    if (charLength(start.query) >= 2) results = { kind: "hits", q: start.query, hits: start.hits };
    runQuery(start.query);
    selectHit(start.hit.id);
  } else {
    renderResults();
    renderPane();
  }

  return () => {
    alive = false;
  };
}
