// The archive page: archived cards, each restorable.

import * as api from "./api.js";
import type { Archived } from "./api.js";
import { Page, attempt, errorMessage, h, replaceChildren } from "./dom.js";

export function archivePage(): Page {
  let disposed = false;
  let status: "loading" | "error" | "ready" = "loading";
  let loadError = "";
  let rows: Archived[] = [];
  let req = 0;
  const restoring: number[] = []; // ids with a restore out
  let inflight = 0;
  let writesStarted = 0;
  let dirty = false;
  let restoreError = "";

  const listEl = h("div", { testid: "archived", class: "archived" });
  const errorEl = h("div", { class: "messages" });
  const el = h("div", { class: "archive-page" }, h("h2", {}, "Archive"), errorEl, listEl);

  function sanitize(list: unknown): Archived[] {
    if (!Array.isArray(list)) return [];
    return (list as Archived[]).filter(a => a && typeof a.id === "number").map(a => ({ id: a.id, title: String(a.title ?? "") }));
  }

  function load(): void {
    status = "loading";
    const r = ++req;
    attempt(() => api.fetchArchived()).then(
      list => {
        if (disposed || r !== req) return;
        status = "ready";
        rows = sanitize(list);
        render();
      },
      e => {
        if (disposed || r !== req) return;
        status = "error";
        loadError = errorMessage(e);
        render();
      },
    );
  }

  function refresh(): void {
    if (disposed || inflight > 0 || !dirty || status !== "ready") return;
    dirty = false;
    const gen = writesStarted;
    const r = ++req;
    attempt(() => api.fetchArchived()).then(
      list => {
        if (disposed || r !== req || gen !== writesStarted) return;
        rows = sanitize(list);
        render();
      },
      () => {},
    );
  }

  function restore(id: number): void {
    restoreError = "";
    restoring.push(id);
    inflight++;
    writesStarted++;
    render();
    const settle = (then: () => void) => {
      if (disposed) return;
      const i = restoring.indexOf(id);
      if (i >= 0) restoring.splice(i, 1);
      inflight--;
      then();
      dirty = true;
      refresh();
      render();
    };
    attempt(() => api.restoreCard(id)).then(
      () =>
        settle(() => {
          rows = rows.filter(a => a.id !== id);
        }),
      e =>
        settle(() => {
          restoreError = `restore error: ${errorMessage(e)}`;
        }),
    );
  }

  function render(): void {
    if (disposed) return;
    replaceChildren(errorEl, [restoreError && h("div", { testid: "restore-error", class: "error", role: "alert" }, restoreError)]);
    if (status === "loading") {
      replaceChildren(listEl, [h("p", { class: "muted" }, "loading archive")]);
      return;
    }
    if (status === "error") {
      const retry = h("button", { testid: "retry-archive", type: "button" }, "Retry");
      retry.addEventListener("click", () => {
        load();
        render();
      });
      replaceChildren(listEl, [h("p", { class: "error", role: "alert" }, `archive error: ${loadError}`), retry]);
      return;
    }
    const shown = rows.filter(a => !restoring.includes(a.id));
    if (!shown.length) {
      replaceChildren(listEl, [h("p", { class: "muted" }, "nothing archived")]);
      return;
    }
    replaceChildren(listEl, [
      h(
        "ul",
        { class: "archived-list" },
        ...shown.map(a => {
          const b = h("button", { testid: "restore", type: "button", "aria-label": `Restore #${a.id} ${a.title}` }, "Restore");
          b.addEventListener("click", () => restore(a.id));
          return h("li", { class: "card-row" }, h("span", { testid: "archived-card", class: "card" }, `#${a.id} ${a.title}`), b);
        }),
      ),
    ]);
  }

  load();
  render();
  return {
    el,
    dispose() {
      disposed = true;
    },
  };
}
