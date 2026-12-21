import * as api from "./api.js";
import type { Hit, Item } from "./api.js";
import type { AppContext, HelpSeed, Page } from "./context.js";
import { button, el, errorMessage, fill, textInput } from "./dom.js";

type ItemState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "notfound" }
  | { status: "ok"; item: Item };

export function mountHelp(root: HTMLElement, _ctx: AppContext, seed?: HelpSeed): Page {
  let alive = true;
  let req = 0;
  const next = () => ++req;

  /** the results on screen, kept until newer ones replace them */
  let shown: { q: string; hits: Hit[] } | null = null;
  let searching = false;
  let searchError: string | null = null;
  let searchReq = 0;

  let selectedId: number | null = null;
  let item: ItemState = { status: "none" };
  let itemReq = 0;

  const query = textInput("query", "", "Search help");
  query.setAttribute("type", "search");
  const results = el("div", { testid: "results", "aria-live": "polite" });
  const pane = el("div", { testid: "item", class: "section" });

  fill(root, el("section", {}, el("label", {}, "Search ", query), results, pane));

  query.addEventListener("input", () => runQuery(query.value));

  function runQuery(q: string): void {
    searchReq = next(); // drop any answer still on its way
    searchError = null;
    if (q.length < 2) {
      shown = null;
      searching = false;
      renderResults();
      return;
    }
    const mine = searchReq;
    searching = true;
    renderResults();
    api.search(q).then(
      hits => {
        if (!alive || mine !== searchReq) return;
        searching = false;
        shown = { q, hits };
        renderResults();
      },
      err => {
        if (!alive || mine !== searchReq) return;
        searching = false;
        shown = null;
        searchError = errorMessage(err);
        renderResults();
      },
    );
  }

  function renderResults(): void {
    const q = query.value;
    if (q.length === 0) {
      fill(results);
      return;
    }
    if (q.length === 1) {
      fill(results, el("p", { class: "muted" }, `too short: ${q}`));
      return;
    }
    const parts: (Node | null)[] = [];
    if (searching) parts.push(el("p", { class: "muted" }, "searching…"));
    if (searchError !== null) parts.push(el("p", { class: "error" }, `search failed: ${searchError}`));
    if (shown) {
      parts.push(el("p", {}, `${shown.hits.length} results for ${shown.q}`));
      const ul = el("ul", { role: "listbox" });
      for (const h of shown.hits) {
        const selected = h.id === selectedId;
        const li = el(
          "li",
          { testid: "hit", class: selected ? "hit selected" : "hit", role: "option", tabindex: "0", "aria-selected": String(selected) },
          selected ? `> ${h.name}` : h.name,
        );
        li.addEventListener("click", () => pick(h.id));
        li.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pick(h.id);
          }
        });
        ul.appendChild(li);
      }
      parts.push(ul);
    }
    fill(results, ...parts);
  }

  function pick(id: number): void {
    selectedId = id;
    renderResults();
    loadItem();
  }

  function loadItem(): void {
    if (selectedId === null) return;
    const id = selectedId;
    const mine = (itemReq = next());
    item = { status: "loading" };
    renderItem();
    api.fetchItem(id).then(
      it => {
        if (!alive || mine !== itemReq) return;
        item = it ? { status: "ok", item: it } : { status: "notfound" };
        renderItem();
      },
      err => {
        if (!alive || mine !== itemReq) return;
        item = { status: "error", message: errorMessage(err) };
        renderItem();
      },
    );
  }

  function renderItem(): void {
    switch (item.status) {
      case "none":
        fill(pane, el("p", { class: "muted" }, "pick a result"));
        break;
      case "loading":
        fill(pane, el("p", { class: "muted" }, "loading…"));
        break;
      case "notfound":
        fill(pane, el("p", { class: "error" }, `item ${selectedId} not found`));
        break;
      case "error":
        fill(pane, el("p", { class: "error" }, `failed: ${item.message}`), button("retry-item", "retry", loadItem));
        break;
      case "ok":
        fill(pane, el("h2", {}, item.item.name), el("p", {}, item.item.blurb));
        break;
    }
  }

  if (seed) {
    query.value = seed.query;
    selectedId = seed.selectedId;
    runQuery(seed.query);
    // the hits already known stay on screen until the fresh search answers
    if (seed.query.length >= 2 && shown === null) {
      shown = { q: seed.query, hits: seed.hits };
      renderResults();
    }
    loadItem();
  } else {
    renderResults();
    renderItem();
  }

  return {
    dispose() {
      alive = false;
    },
  };
}
