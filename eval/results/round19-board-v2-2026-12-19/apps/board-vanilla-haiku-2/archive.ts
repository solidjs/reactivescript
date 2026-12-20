// The archive page: archived cards, each with a restore button.
import { fetchArchived, restoreCard, type Archived } from "./api.js";
import { h, messageOf } from "./dom.js";

interface ArchiveRow {
  id: number;
  title: string;
}

interface ArchiveState {
  status: "loading" | "ok" | "error";
  error: string;
  items: ArchiveRow[];
  restoreError: string;
}

/** Mount the archive page into `root`. Returns the function that stops it. */
export function mountArchive(root: HTMLElement): () => void {
  let alive = true;
  const state: ArchiveState = { status: "loading", error: "", items: [], restoreError: "" };

  const status = h("p", { class: "muted" });
  const list = h("ul", { class: "archived-list" });
  const restoreError = h("p", { "data-testid": "restore-error", role: "alert", class: "error" });
  root.replaceChildren(
    h("section", { class: "archive" }, [
      h("h2", { text: "Archive" }),
      h("div", { "data-testid": "archived" }, [status, list]),
      restoreError,
    ]),
  );

  function render(): void {
    if (!alive) return;
    status.textContent = state.status === "loading" ? "loading archive"
      : state.status === "error" ? `archive error: ${state.error}` : "";
    list.replaceChildren(...state.items.map(item => h("li", { class: "archived-row" }, [
      h("span", { "data-testid": "archived-card", text: `#${item.id} ${item.title}` }),
      h("button", { type: "button", "data-testid": "restore", text: "Restore", on: { click: () => restore(item) } }),
    ])));
    restoreError.textContent = state.restoreError;
  }

  function restore(item: ArchiveRow): void {
    const index = state.items.indexOf(item);
    if (index < 0) return;
    state.items.splice(index, 1);
    state.restoreError = "";
    render();
    restoreCard(item.id).catch((e: unknown) => {
      if (!alive) return;
      state.items.splice(Math.min(index, state.items.length), 0, item);
      state.restoreError = `restore error: ${messageOf(e)}`;
      render();
    });
  }

  fetchArchived().then((items: Archived[]) => {
    if (!alive) return;
    state.status = "ok";
    state.items = items.map(item => ({ id: item.id, title: item.title }));
    render();
  }, (e: unknown) => {
    if (!alive) return;
    state.status = "error";
    state.error = messageOf(e);
    render();
  });

  render();
  return () => { alive = false; };
}
