import { fetchItem, search } from "./api.js";
import type { Hit, Item } from "./api.js";
import { h } from "./dom";
import { attempt, messageOf } from "./errors";
import type { HelpInit } from "./shell";

type ItemState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; item: Item }
  | { status: "notfound"; id: number }
  | { status: "error"; id: number; error: string };

/** The help page. `init` opens it as if the user had typed a query and picked a hit. */
export function mountHelp(host: HTMLElement, init?: HelpInit): () => void {
  let alive = true;
  let searchGen = 0;
  let itemGen = 0;
  let line = "";
  let hits: Hit[] = [];
  let selected: Hit | null = null;
  let item: ItemState = { status: "idle" };

  const queryInput = h("input", { testid: "query", onInput: (q) => onQuery(q) });
  const resultsEl = h("div", { testid: "results" });
  const itemEl = h("div", { testid: "item" });
  host.replaceChildren(h("label", {}, "Search ", queryInput), resultsEl, itemEl);

  function onQuery(q: string): void {
    selected = null;
    itemGen++;
    item = { status: "idle" };
    renderItem();
    runSearch(q);
  }

  function runSearch(q: string): void {
    const gen = ++searchGen;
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
    line = "searching…";
    renderResults();
    attempt(() => search(q)).then(
      (found) => {
        if (!alive || gen !== searchGen) return;
        hits = found;
        line = `${found.length} results for ${q}`;
        renderResults();
      },
      (e: unknown) => {
        if (!alive || gen !== searchGen) return;
        hits = [];
        line = `search failed: ${messageOf(e)}`;
        renderResults();
      },
    );
  }

  function pick(hit: Hit): void {
    selected = hit;
    renderResults();
    loadItem(hit.id);
  }

  function loadItem(id: number): void {
    const gen = ++itemGen;
    item = { status: "loading" };
    renderItem();
    attempt(() => fetchItem(id)).then(
      (found) => {
        if (!alive || gen !== itemGen) return;
        item = found === null ? { status: "notfound", id } : { status: "ready", item: found };
        renderItem();
      },
      (e: unknown) => {
        if (!alive || gen !== itemGen) return;
        item = { status: "error", id, error: messageOf(e) };
        renderItem();
      },
    );
  }

  function renderResults(): void {
    if (!alive) return;
    resultsEl.replaceChildren(
      h("p", {}, line),
      h(
        "ul",
        {},
        ...hits.map((hit) =>
          h(
            "li",
            {},
            h(
              "button",
              { testid: "hit", onClick: () => pick(hit) },
              selected !== null && selected.id === hit.id ? `> ${hit.name}` : hit.name,
            ),
          ),
        ),
      ),
    );
  }

  function renderItem(): void {
    if (!alive) return;
    const st = item;
    if (st.status === "idle") itemEl.replaceChildren("pick a result");
    else if (st.status === "loading") itemEl.replaceChildren("loading…");
    else if (st.status === "ready") itemEl.replaceChildren(h("h3", {}, st.item.name), h("p", {}, st.item.blurb));
    else if (st.status === "notfound") itemEl.replaceChildren(`item ${st.id} not found`);
    else
      itemEl.replaceChildren(
        `failed: ${st.error}`,
        h("button", { testid: "retry-item", onClick: () => loadItem(st.id) }, "retry"),
      );
  }

  renderResults();
  renderItem();
  if (init) {
    queryInput.value = init.query;
    runSearch(init.query);
    if (init.hit) {
      selected = init.hit;
      loadItem(init.hit.id);
    }
  }

  return () => {
    alive = false;
  };
}
