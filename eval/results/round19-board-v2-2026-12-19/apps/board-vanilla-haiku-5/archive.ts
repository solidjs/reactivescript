// The archive page: the archived cards, each with a restore button.
import * as api from "./api.js";
import { errText, h } from "./dom.js";

interface ArchivedRow {
  id: number;
  title: string;
}

/**
 * Mounts the archive page into `root`. Leaving the page means emptying `root` and calling the returned function.
 * @returns discards the page: answers that come later are ignored
 */
export function mountArchive(root: HTMLElement): () => void {
  let alive = true;
  let status: "loading" | "ok" | "error" = "loading";
  let error = "";
  let rows: ArchivedRow[] = [];
  let restoreError = "";

  const list = h("div", { class: "archived", "data-testid": "archived" });
  const restoreMsg = h("p", { class: "notice" });
  root.append(h("section", { class: "archive" }, list, restoreMsg));

  function render(): void {
    list.replaceChildren();
    if (status === "loading") {
      list.textContent = "loading archive";
    } else if (status === "error") {
      list.textContent = `archive error: ${error}`;
    } else {
      list.append(h("ul", { class: "archived-list" }, ...rows.map(row => h("li", { class: "archived-row" },
        h("span", { "data-testid": "archived-card" }, `#${row.id} ${row.title}`),
        h("button", { type: "button", "data-testid": "restore", on: { click: () => restore(row) } }, "restore")))));
    }
    restoreMsg.textContent = restoreError;
  }

  function load(): void {
    status = "loading";
    error = "";
    render();
    api.fetchArchived().then(items => {
      if (!alive) return;
      rows = items.map(x => ({ id: x.id, title: x.title }));
      status = "ok";
      render();
    }, e => {
      if (!alive) return;
      status = "error";
      error = errText(e);
      render();
    });
  }

  function restore(row: ArchivedRow): void {
    const i = rows.indexOf(row);
    restoreError = "";
    rows = rows.filter(r => r !== row);
    render();
    api.restoreCard(row.id).then(() => {}, e => {
      if (!alive) return;
      rows = [...rows];
      rows.splice(Math.min(i, rows.length), 0, row);
      restoreError = `restore error: ${errText(e)}`;
      render();
    });
  }

  load();
  return () => { alive = false; };
}
