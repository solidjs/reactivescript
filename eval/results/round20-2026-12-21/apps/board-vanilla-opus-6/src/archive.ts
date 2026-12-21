import * as api from "./api.js";
import type { Archived } from "./api.js";
import { errorMessage, fill, h } from "./dom.js";
import type { Page } from "./board.js";

export function createArchivePage(): Page {
  let alive = true;
  let status: "loading" | "error" | "ready" = "loading";
  let rows: Archived[] = [];
  let loadError = "";
  let req = 0;
  /** ids taken off the list: restores in the air or accepted */
  const restoring = new Set<number>();
  let restoreError = "";

  const el = h("div", { cls: "archive-page" });
  const errorSlot = h("div", { cls: "errors" });
  const listEl = h("div", { testid: "archived", cls: "archived" });
  el.append(h("h2", { text: "Archive" }), errorSlot, listEl);

  function load(): void {
    const mine = ++req;
    status = "loading";
    loadError = "";
    api.fetchArchived().then(
      list => { if (!alive || mine !== req) return; status = "ready"; rows = list; render(); },
      e => { if (!alive || mine !== req) return; status = "error"; loadError = errorMessage(e); render(); },
    );
  }

  function restore(id: number): void {
    restoreError = "";
    restoring.add(id);
    render();
    let p: Promise<unknown>;
    try { p = api.restoreCard(id); } catch (e) { p = Promise.reject(e); }
    p.then(
      () => { /* stays off the list */ },
      e => {
        if (!alive) return;
        restoring.delete(id);
        restoreError = `restore error: ${errorMessage(e)}`;
        render();
      },
    );
  }

  function render(): void {
    if (!alive) return;
    fill(errorSlot, restoreError ? h("div", { cls: "error", text: restoreError }) : null);
    if (status === "loading") fill(listEl, h("p", { cls: "muted", text: "loading archive" }));
    else if (status === "error") {
      fill(listEl, h("p", { cls: "error", text: `archive error: ${loadError}` }),
        h("button", { testid: "retry-archive", text: "Retry", onClick: () => { load(); render(); } }));
    } else {
      const shown = rows.filter(r => !restoring.has(r.id));
      if (!shown.length) { fill(listEl, h("p", { cls: "muted", text: "nothing archived" })); return; }
      const ul = h("ul", { cls: "cards" });
      for (const r of shown) {
        ul.append(h("li", { cls: "card-row" },
          h("div", { testid: "archived-card", cls: "card", text: `#${r.id} ${r.title}` }),
          h("button", { testid: "restore", text: "Restore", onClick: () => restore(r.id) }),
        ));
      }
      fill(listEl, ul);
    }
  }

  load();
  render();
  return { el, dispose() { alive = false; } };
}
