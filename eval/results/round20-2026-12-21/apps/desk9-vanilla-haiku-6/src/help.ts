import { fetchItem, search } from "./api.js";
import type { Hit, Item } from "./api.js";
import { errMsg, h } from "./dom.js";
import type { Page, Shell } from "./shell.js";

type PaneState =
  | { kind: "none" }
  | { kind: "loading" }
  | { kind: "ready"; item: Item }
  | { kind: "notfound"; id: number }
  | { kind: "error"; id: number; message: string };

export function helpPage(host: HTMLElement, shell: Shell, start?: { query: string; hitId: number }): Page {
  let alive = true;
  let searchSeq = 0;
  let itemSeq = 0;
  let hits: Hit[] = [];
  let searchStatus = "";
  let selectedId: number | null = null;
  let pane: PaneState = { kind: "none" };

  const queryInput = h("input", { type: "text", "data-testid": "query", "aria-label": "Search help", autocomplete: "off" });
  const statusLine = h("p", { class: "status", role: "status" });
  const hitList = h("ul", { class: "plain hits" });
  const results = h("div", { class: "results", "data-testid": "results" }, statusLine, hitList);
  const itemPane = h("div", { class: "item", "data-testid": "item", role: "region", "aria-live": "polite" });

  host.replaceChildren(
    h("div", { class: "help" }, h("label", {}, "Search ", queryInput), h("div", { class: "split" }, results, itemPane)),
  );

  function renderResults(): void {
    statusLine.textContent = searchStatus;
    hitList.replaceChildren(
      ...hits.map((hit) => {
        const selected = hit.id === selectedId;
        return h(
          "li",
          {},
          h(
            "button",
            {
              type: "button",
              "data-testid": "hit",
              "aria-current": selected ? "true" : undefined,
              onclick: () => selectHit(hit.id),
            },
            `${selected ? "> " : ""}${hit.name}`,
          ),
        );
      }),
    );
  }

  function renderPane(): void {
    const state = pane;
    switch (state.kind) {
      case "none":
        itemPane.replaceChildren(h("p", { class: "status" }, "pick a result"));
        return;
      case "loading":
        itemPane.replaceChildren(h("p", { class: "status" }, "loading…"));
        return;
      case "ready":
        itemPane.replaceChildren(h("h2", {}, state.item.name), h("p", {}, state.item.blurb));
        return;
      case "notfound":
        itemPane.replaceChildren(h("p", { class: "status" }, `item ${state.id} not found`));
        return;
      case "error": {
        const id = state.id;
        itemPane.replaceChildren(
          h("p", { class: "error" }, `failed: ${state.message}`),
          h("button", { type: "button", "data-testid": "retry-item", onclick: () => loadItem(id) }, "retry"),
        );
        return;
      }
    }
  }

  function loadItem(id: number): void {
    const my = ++itemSeq;
    pane = { kind: "loading" };
    renderPane();
    fetchItem(id).then(
      (found) => {
        if (!alive || my !== itemSeq) return;
        pane = found === null ? { kind: "notfound", id } : { kind: "ready", item: found };
        renderPane();
      },
      (e: unknown) => {
        if (!alive || my !== itemSeq) return;
        pane = { kind: "error", id, message: errMsg(e) };
        renderPane();
      },
    );
  }

  function selectHit(id: number): void {
    selectedId = id;
    renderResults();
    loadItem(id);
  }

  /** Run a search for `q`. When `select` is given, that hit is selected once these results arrive. */
  function runSearch(q: string, select?: number): void {
    const my = ++searchSeq;
    if (q.length === 0) {
      hits = [];
      searchStatus = "";
      renderResults();
      return;
    }
    if (q.length === 1) {
      hits = [];
      searchStatus = `too short: ${q}`;
      renderResults();
      return;
    }
    searchStatus = "searching…";
    renderResults();
    search(q).then(
      (found) => {
        if (!alive || my !== searchSeq) return;
        hits = found;
        searchStatus = `${found.length} results for ${q}`;
        renderResults();
        if (select !== undefined) selectHit(select);
      },
      (e: unknown) => {
        if (!alive || my !== searchSeq) return;
        hits = [];
        searchStatus = `search failed: ${errMsg(e)}`;
        renderResults();
      },
    );
  }

  queryInput.addEventListener("input", () => runSearch(queryInput.value));

  renderResults();
  renderPane();
  if (start !== undefined) {
    queryInput.value = start.query;
    runSearch(start.query, start.hitId);
  }

  return {
    dispose() {
      alive = false;
    },
  };
}
