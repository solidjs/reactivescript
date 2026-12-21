import { fetchArchived, restoreCard } from "./api.js";
import type { Archived } from "./api.js";
import { h, message } from "./dom.js";
import type { Page } from "./dom.js";

/** The archive page. Opened fresh each time: it loads its list when it opens. */
export class ArchivePage implements Page {
  private alive = true;
  private gen = 0;
  private status: "loading" | "error" | "ready" = "loading";
  private error = "";
  private rows: Archived[] = [];
  private restoreErr = "";
  private readonly restoreError = h("p", { class: "error", testid: "restore-error", role: "alert" });
  private readonly list = h("div", { class: "archived-list", testid: "archived" });

  constructor(root: HTMLElement) {
    root.replaceChildren(
      h("section", { class: "archive" }, h("h2", {}, "Archive"), this.restoreError, this.list),
    );
    void this.load();
  }

  dispose(): void {
    this.alive = false;
  }

  private async load(): Promise<void> {
    const gen = ++this.gen;
    this.status = "loading";
    this.error = "";
    this.refresh();
    try {
      const rows = await fetchArchived();
      if (!this.alive || gen !== this.gen) return;
      this.rows = rows;
      this.status = "ready";
    } catch (e) {
      if (!this.alive || gen !== this.gen) return;
      this.status = "error";
      this.error = message(e);
    }
    this.refresh();
  }

  private async restore(card: Archived): Promise<void> {
    const index = this.rows.indexOf(card);
    if (index < 0) return;
    this.rows.splice(index, 1);
    this.restoreErr = "";
    this.refresh();
    try {
      await restoreCard(card.id);
    } catch (e) {
      if (!this.alive) return;
      this.rows.splice(Math.min(index, this.rows.length), 0, card);
      this.restoreErr = `restore error: ${message(e)}`;
      this.refresh();
    }
  }

  private refresh(): void {
    if (!this.alive) return;
    this.restoreError.textContent = this.restoreErr;
    const items: Node[] = [];
    if (this.status === "loading") {
      items.push(h("p", { class: "muted" }, "loading archive"));
    } else if (this.status === "error") {
      items.push(
        h("p", { class: "error" }, `archive error: ${this.error}`),
        h("button", { type: "button", testid: "retry-archive", on: { click: () => void this.load() } }, "retry"),
      );
    } else {
      for (const card of this.rows) items.push(this.row(card));
    }
    this.list.replaceChildren(...items);
  }

  private row(card: Archived): HTMLElement {
    return h(
      "div",
      { class: "archived-row" },
      h("div", { testid: "archived-card" }, `#${card.id} ${card.title}`),
      h("button", { type: "button", testid: "restore", on: { click: () => void this.restore(card) } }, "restore"),
    );
  }
}
