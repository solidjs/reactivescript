import { fetchItem, search } from "./api.js";
import type { Hit, Item } from "./api.js";
import { attempt, messageOf, type HelpStart } from "./app.js";
import { h } from "./dom.js";

type ItemState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; item: Item }
  | { status: "missing" }
  | { status: "error"; error: string };

/** The help page. `start` opens it as if the user had typed a query and clicked one hit. */
export function mountHelp(container: HTMLElement, start?: HelpStart): () => void {
  let alive = true;
  let searchToken = 0;
  let itemToken = 0;
  let lastQuery = "";
  let line = "";
  let hits: Hit[] = [];
  let selectedId: number | null = null;
  let item: ItemState = { status: "idle" };

  const queryInput = h("input", {
    testid: "query",
    value: start ? start.query : "",
    attrs: { type: "search", "aria-label": "Search help" },
    onInput: () => runSearch(queryInput.value),
  });
  const resultsEl = h("div", { testid: "results" });
  const itemEl = h("div", { testid: "item" });
  container.append(h("label", {}, "Search help ", queryInput), resultsEl, itemEl);

  if (start) {
    runSearch(start.query);
    selectHit(start.hitId);
  } else {
    renderResults();
    renderItem();
  }

  function runSearch(q: string): void {
    if (q === lastQuery) return;
    lastQuery = q;
    const token = ++searchToken;
    if (q.length === 0) {
      line = "";
      hits = [];
      renderResults();
      return;
    }
    if (q.length === 1) {
      line = `too short: ${q}`;
      hits = [];
      renderResults();
      return;
    }
    // Earlier hits stay on screen until these arrive.
    line = "searching…";
    renderResults();
    attempt(() => search(q)).then(
      (found) => {
        if (!alive || token !== searchToken) return;
        hits = found;
        line = `${found.length} results for ${q}`;
        renderResults();
      },
      (e: unknown) => {
        if (!alive || token !== searchToken) return;
        hits = [];
        line = `search failed: ${messageOf(e)}`;
        renderResults();
      },
    );
  }

  function renderResults(): void {
    if (!alive) return;
    resultsEl.replaceChildren(
      h("p", { text: line }),
      h(
        "ul",
        {},
        ...hits.map((hit) =>
          h(
            "li",
            {},
            h("button", {
              testid: "hit",
              text: `${hit.id === selectedId ? "> " : ""}${hit.name}`,
              onClick: () => selectHit(hit.id),
            }),
          ),
        ),
      ),
    );
  }

  function selectHit(id: number): void {
    selectedId = id;
    renderResults();
    loadItem();
  }

  function loadItem(): void {
    if (selectedId === null) return;
    const id = selectedId;
    const token = ++itemToken;
    item = { status: "loading" };
    renderItem();
    attempt(() => fetchItem(id)).then(
      (found) => {
        if (!alive || token !== itemToken) return;
        item = found === null ? { status: "missing" } : { status: "ready", item: found };
        renderItem();
      },
      (e: unknown) => {
        if (!alive || token !== itemToken) return;
        item = { status: "error", error: messageOf(e) };
        renderItem();
      },
    );
  }

  function renderItem(): void {
    if (!alive) return;
    let kids: Node[] = [];
    switch (item.status) {
      case "idle":
        kids = [h("p", { text: "pick a result" })];
        break;
      case "loading":
        kids = [h("p", { text: "loading…" })];
        break;
      case "missing":
        kids = [h("p", { text: `item ${selectedId} not found` })];
        break;
      case "error":
        kids = [
          h("p", { cls: "error", text: `failed: ${item.error}` }),
          h("button", { testid: "retry-item", text: "retry", onClick: () => loadItem() }),
        ];
        break;
      case "ready":
        kids = [h("h2", { text: item.item.name }), h("p", { text: item.item.blurb })];
        break;
    }
    itemEl.replaceChildren(...kids);
  }

  return () => {
    alive = false;
  };
}
