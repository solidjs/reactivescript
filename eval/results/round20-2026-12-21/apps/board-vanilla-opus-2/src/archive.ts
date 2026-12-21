import { fetchArchived, restoreCard, type Archived } from "./api.js";
import { button, el, errMsg, showMessage, type Page } from "./dom.js";

export function createArchive(): Page {
  let alive = true;
  let status: "loading" | "error" | "ready" = "loading";
  let cards: Archived[] = [];
  let error = "";
  let token = 0;
  let silent = false;
  /** restores sent and not yet answered (their rows are hidden) */
  const restoring: { id: number }[] = [];
  let writes = 0;
  let restoreError = "";

  function load(quiet: boolean): void {
    const t = ++token;
    silent = quiet;
    if (!quiet) {
      status = "loading";
      error = "";
    }
    fetchArchived().then(
      list => {
        if (!alive || t !== token) return;
        status = "ready";
        cards = list.map(x => ({ ...x }));
        error = "";
        silent = false;
        render();
      },
      err => {
        if (!alive || t !== token) return;
        silent = false;
        if (status !== "ready") {
          status = "error";
          error = errMsg(err);
        }
        render();
      },
    );
  }

  function restore(id: number): void {
    if (restoring.some(r => r.id === id)) return;
    restoreError = "";
    const op = { id };
    restoring.push(op);
    writes++;
    if (silent && status !== "loading") {
      token++;
      silent = false;
    }
    render();
    const settle = () => {
      const i = restoring.indexOf(op);
      if (i >= 0) restoring.splice(i, 1);
      writes--;
      if (writes === 0) load(true);
      render();
    };
    restoreCard(id).then(
      () => {
        if (!alive) return;
        cards = cards.filter(c => c.id !== id);
        settle();
      },
      err => {
        if (!alive) return;
        restoreError = `restore error: ${errMsg(err)}`;
        settle();
      },
    );
  }

  const root = el("section", { cls: "archive-page" });
  const notices = el("div", { cls: "notices" });
  const restoreErrorEl = el("p", { testid: "restore-error", cls: "error" });
  restoreErrorEl.setAttribute("role", "alert");
  const list = el("div", { testid: "archived", cls: "archived" });
  root.append(el("h2", { cls: "page-title", text: "Archive" }), notices, list);

  function render(): void {
    if (!alive) return;
    showMessage(notices, restoreErrorEl, restoreError);
    const nodes: Node[] = [];
    if (status === "loading") nodes.push(el("p", { cls: "muted", text: "loading archive" }));
    else if (status === "error") {
      nodes.push(
        el("p", { cls: "error", text: `archive error: ${error}` }),
        button("retry-archive", "retry", () => {
          load(false);
          render();
        }),
      );
    } else {
      const shown = cards.filter(c => !restoring.some(r => r.id === c.id));
      if (!shown.length) nodes.push(el("p", { cls: "muted empty", text: "nothing archived" }));
      else {
        const ul = el("ul", { cls: "cards" });
        for (const c of shown) {
          const b = button("restore", "restore", () => restore(c.id), "btn small");
          b.setAttribute("aria-label", `restore #${c.id}`);
          ul.append(el("li", { cls: "card-row" }, el("div", { testid: "archived-card", cls: "card static", text: `#${c.id} ${c.title}` }), b));
        }
        nodes.push(ul);
      }
    }
    list.replaceChildren(...nodes);
  }

  load(false);
  render();

  return {
    root,
    dispose() {
      alive = false;
    },
  };
}
