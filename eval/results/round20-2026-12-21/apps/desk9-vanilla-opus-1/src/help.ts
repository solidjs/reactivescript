import * as api from "./api.js";
import type { Hit, Item } from "./api.js";
import { el, errMsg, setChildren } from "./dom.js";

export type HelpInit = { query: string; hits: Hit[]; selectedId: number };

type Results =
  | { status: "empty" }
  | { status: "short"; q: string }
  | { status: "searching"; prev: { q: string; hits: Hit[] } | null }
  | { status: "loaded"; q: string; hits: Hit[] }
  | { status: "error"; msg: string };
type ItemState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "loaded"; item: Item }
  | { status: "notfound"; id: number }
  | { status: "error"; msg: string };

export function mountHelp(container: HTMLElement, init?: HelpInit): () => void {
  let alive = true;
  let results: Results = { status: "empty" };
  let searchSeq = 0;
  let selectedId: number | null = null;
  let item: ItemState = { status: "none" };
  let itemSeq = 0;

  const query = el("input", {
    testid: "query",
    type: "search",
    value: "",
    placeholder: "Search help",
    "aria-label": "Search help",
    oninput: () => runQuery(query.value),
  });
  const resultsEl = el("div", { testid: "results", class: "results", "aria-live": "polite" });
  const itemEl = el("div", { testid: "item", class: "item" });

  setChildren(container, el("section", { class: "help" }, query, el("div", { class: "split" }, resultsEl, itemEl)));

  function lastHits(): { q: string; hits: Hit[] } | null {
    if (results.status === "loaded") return { q: results.q, hits: results.hits };
    if (results.status === "searching") return results.prev;
    return null;
  }

  function runQuery(q: string): void {
    const s = ++searchSeq;
    if (q.length === 0) {
      results = { status: "empty" };
    } else if (q.length < 2) {
      results = { status: "short", q };
    } else {
      results = { status: "searching", prev: lastHits() };
      api.search(q).then(
        hits => {
          if (!alive || s !== searchSeq) return;
          results = { status: "loaded", q, hits: hits.map(h => ({ id: h.id, name: h.name })) };
          render();
        },
        e => {
          if (!alive || s !== searchSeq) return;
          results = { status: "error", msg: errMsg(e) };
          render();
        },
      );
    }
    render();
  }

  function selectHit(id: number, force = false): void {
    if (!force && selectedId === id) return;
    selectedId = id;
    loadItem(id);
  }

  function loadItem(id: number): void {
    const s = ++itemSeq;
    item = { status: "loading" };
    render();
    api.fetchItem(id).then(
      it => {
        if (!alive || s !== itemSeq) return;
        item = it === null ? { status: "notfound", id } : { status: "loaded", item: it };
        render();
      },
      e => {
        if (!alive || s !== itemSeq) return;
        item = { status: "error", msg: errMsg(e) };
        render();
      },
    );
  }

  function hitList(hits: Hit[]): HTMLElement {
    return el("ul", {},
      hits.map(h =>
        el("li", {
          testid: "hit",
          class: h.id === selectedId ? "hit selected" : "hit",
          role: "button",
          tabindex: 0,
          onclick: () => selectHit(h.id),
          onkeydown: (e: Event) => {
            if ((e as KeyboardEvent).key === "Enter") selectHit(h.id);
          },
        }, h.id === selectedId ? `> ${h.name}` : h.name),
      ),
    );
  }

  function render(): void {
    if (!alive) return;
    switch (results.status) {
      case "empty":
        setChildren(resultsEl);
        break;
      case "short":
        setChildren(resultsEl, `too short: ${results.q}`);
        break;
      case "searching":
        setChildren(
          resultsEl,
          el("div", { class: "status" }, "searching…"),
          results.prev ? [el("div", {}, `${results.prev.hits.length} results for ${results.prev.q}`), hitList(results.prev.hits)] : null,
        );
        break;
      case "loaded":
        setChildren(resultsEl, el("div", {}, `${results.hits.length} results for ${results.q}`), hitList(results.hits));
        break;
      case "error":
        setChildren(resultsEl, el("div", { class: "error" }, `search failed: ${results.msg}`));
        break;
    }
    switch (item.status) {
      case "none":
        setChildren(itemEl, "pick a result");
        break;
      case "loading":
        setChildren(itemEl, "loading…");
        break;
      case "loaded":
        setChildren(itemEl, el("h2", {}, item.item.name), el("p", {}, item.item.blurb));
        break;
      case "notfound":
        setChildren(itemEl, `item ${item.id} not found`);
        break;
      case "error": {
        const id = selectedId;
        setChildren(
          itemEl,
          el("div", { class: "error" }, `failed: ${item.msg}`),
          el("button", { testid: "retry-item", type: "button", onclick: () => id !== null && selectHit(id, true) }, "retry"),
        );
        break;
      }
    }
  }

  if (init) {
    query.value = init.query;
    if (init.query.length >= 2) {
      searchSeq++;
      results = { status: "loaded", q: init.query, hits: init.hits.map(h => ({ id: h.id, name: h.name })) };
    } else {
      runQuery(init.query);
    }
    selectHit(init.selectedId);
  }
  render();

  return () => {
    alive = false;
  };
}
