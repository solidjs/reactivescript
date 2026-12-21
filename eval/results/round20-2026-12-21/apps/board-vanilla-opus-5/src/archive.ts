// The archive page: archived cards, restorable. Restores are optimistic and layered over what the server last said.

import * as api from "./api.js";
import type { Archived } from "./api.js";
import { btn, call, el, errMsg, fill, keepFocus } from "./dom";

export function mountArchive(host: HTMLElement): { dispose(): void } {
  let disposed = false;
  let status: "loading" | "error" | "ok" = "loading";
  let error = "";
  let rows: Archived[] = [];
  let req = 0;
  let restoring: { seq: number; id: number }[] = [];
  let writeSeq = 0;
  let outstanding = 0;
  let stale = false;
  let restoreError = "";

  const list = el("div", { testid: "archived", class: "archived" });
  const errors = el("div", { "aria-live": "polite" });
  host.append(el("h2", {}, "Archive"), errors, list);

  function load(background: boolean): void {
    const mine = ++req;
    const asked = writeSeq;
    if (!background) { status = "loading"; error = ""; rows = []; render(); }
    call(() => api.fetchArchived()).then(
      list => {
        if (disposed || mine !== req) return;
        if (status === "ok" && (asked !== writeSeq || outstanding > 0)) {
          stale = true;
          if (outstanding === 0) refresh();
          return;
        }
        status = "ok"; error = ""; rows = Array.isArray(list) ? list : [];
        render();
      },
      err => {
        if (disposed || mine !== req) return;
        if (status === "ok") return;   // a background refresh failed: keep what we show
        status = "error"; error = errMsg(err);
        render();
      },
    );
  }

  function refresh(): void {
    if (disposed || !stale || status !== "ok") return;
    stale = false;
    load(true);
  }

  function onRestore(id: number): void {
    if (disposed || restoring.some(r => r.id === id)) return;
    restoreError = "";
    const seq = ++writeSeq;
    outstanding++;
    restoring.push({ seq, id });
    render();
    const settle = () => {
      outstanding--;
      stale = true;
      if (outstanding === 0) refresh();
    };
    call(() => api.restoreCard(id)).then(
      () => {
        if (disposed) return;
        restoring = restoring.filter(r => r.seq !== seq);
        rows = rows.filter(r => r.id !== id);
        render();
        settle();
      },
      err => {
        if (disposed) return;
        restoring = restoring.filter(r => r.seq !== seq);
        restoreError = `restore error: ${errMsg(err)}`;
        render();
        settle();
      },
    );
  }

  function render(): void {
    if (disposed) return;
    keepFocus(host, () => {
      fill(errors, ...(restoreError ? [el("p", { testid: "restore-error", class: "error", role: "alert" }, restoreError)] : []));
      if (status === "loading") fill(list, el("p", { class: "muted" }, "loading archive"));
      else if (status === "error") {
        fill(list, el("p", { class: "error", role: "alert" }, `archive error: ${error}`),
          btn("retry-archive", "Retry", () => load(false), { fk: "retry-archive" }));
      } else {
        const shown = rows.filter(r => !restoring.some(x => x.id === r.id));
        if (!shown.length) fill(list, el("p", { class: "muted" }, "Nothing archived."));
        else fill(list, ...shown.map(r => el("div", { class: "card-row" },
          el("span", { testid: "archived-card", class: "card static" }, `#${r.id} ${r.title}`),
          btn("restore", "restore", () => onRestore(r.id), { title: `Restore #${r.id} to To do`, fk: `restore:${r.id}` }),
        )));
      }
    });
  }

  load(false);

  return {
    dispose() {
      disposed = true;
      host.replaceChildren();
    },
  };
}
