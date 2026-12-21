import { fetchItem, search } from "./api.js";
import type { Hit, Item } from "./api.js";
import { button, errorMessage, node, textInput } from "./dom.js";
import type { HelpSeed, Page } from "./shell.js";

type ItemState =
  | { kind: "none" }
  | { kind: "loading" }
  | { kind: "ok"; item: Item }
  | { kind: "notfound" }
  | { kind: "error"; message: string };

const MIN_QUERY = 2;

export function createHelpPage(seed?: HelpSeed): Page {
  return new HelpPage(seed);
}

class HelpPage implements Page {
  readonly root: HTMLElement;

  private alive = true;
  private readonly queryInput: HTMLInputElement;
  private readonly statusEl: HTMLElement;
  private readonly hitList: HTMLElement;
  private readonly itemBox: HTMLElement;

  private searchToken = 0;
  private statusText = "";
  private hits: Hit[] = [];
  private selectedId: number | null = null;
  private itemToken = 0;
  private item: ItemState = { kind: "none" };

  constructor(seed?: HelpSeed) {
    this.root = node("section");
    this.queryInput = textInput("query", "Search help");
    this.statusEl = node("p");
    this.hitList = node("ul");
    this.itemBox = node("section", { testid: "item" });

    const results = node("div", { testid: "results" });
    results.append(this.statusEl, this.hitList);
    this.root.append(this.queryInput, results, this.itemBox);

    this.queryInput.addEventListener("input", () => this.onQuery());
    this.renderItem();

    if (seed !== undefined) {
      this.queryInput.value = seed.query;
      this.onQuery();
      this.selectHit(seed.hitId);
    }
  }

  dispose(): void {
    this.alive = false;
  }

  private onQuery(): void {
    const query = this.queryInput.value;
    const token = ++this.searchToken;
    if (query.length === 0) {
      this.hits = [];
      this.statusText = "";
    } else if (query.length < MIN_QUERY) {
      this.hits = [];
      this.statusText = `too short: ${query}`;
    } else {
      this.statusText = "searching…";
      void this.runSearch(query, token);
    }
    this.renderResults();
  }

  private async runSearch(query: string, token: number): Promise<void> {
    try {
      const hits = await search(query);
      if (!this.alive || token !== this.searchToken) return;
      this.hits = hits;
      this.statusText = `${hits.length} results for ${query}`;
    } catch (error) {
      if (!this.alive || token !== this.searchToken) return;
      this.hits = [];
      this.statusText = `search failed: ${errorMessage(error)}`;
    }
    this.renderResults();
  }

  private selectHit(id: number): void {
    this.selectedId = id;
    this.renderResults();
    void this.loadItem(id);
  }

  private retryItem(): void {
    if (this.selectedId !== null) void this.loadItem(this.selectedId);
  }

  private async loadItem(id: number): Promise<void> {
    const token = ++this.itemToken;
    this.item = { kind: "loading" };
    this.renderItem();
    try {
      const item = await fetchItem(id);
      if (!this.alive || token !== this.itemToken) return;
      this.item = item === null ? { kind: "notfound" } : { kind: "ok", item };
    } catch (error) {
      if (!this.alive || token !== this.itemToken) return;
      this.item = { kind: "error", message: errorMessage(error) };
    }
    this.renderItem();
  }

  private renderResults(): void {
    this.statusEl.textContent = this.statusText;
    const items = this.hits.map((hit) => {
      const label = hit.id === this.selectedId ? `> ${hit.name}` : hit.name;
      const li = node("li");
      li.append(button("hit", label, () => this.selectHit(hit.id)));
      return li;
    });
    this.hitList.replaceChildren(...items);
  }

  private renderItem(): void {
    const state = this.item;
    const kids: Node[] = [];
    switch (state.kind) {
      case "none":
        kids.push(node("p", { text: "pick a result" }));
        break;
      case "loading":
        kids.push(node("p", { text: "loading…" }));
        break;
      case "ok":
        kids.push(node("h3", { text: state.item.name }), node("p", { text: state.item.blurb }));
        break;
      case "notfound":
        kids.push(node("p", { text: `item ${this.selectedId} not found` }));
        break;
      case "error":
        kids.push(
          node("p", { text: `failed: ${state.message}` }),
          button("retry-item", "retry", () => this.retryItem()),
        );
        break;
    }
    this.itemBox.replaceChildren(...kids);
  }
}
