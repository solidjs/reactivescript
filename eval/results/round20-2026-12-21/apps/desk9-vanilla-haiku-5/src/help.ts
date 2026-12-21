import { fetchItem, search } from "./api.js";
import { attempt, btn, errMsg, h, input } from "./dom.js";
import type { HelpHandoff, Instance } from "./shell.js";

interface Hit {
  id: number;
  name: string;
}
interface Item {
  id: number;
  name: string;
  blurb: string;
}
type View =
  | { s: "none" }
  | { s: "loading" }
  | { s: "ok"; item: Item }
  | { s: "notfound"; id: number }
  | { s: "err"; id: number; msg: string };

export function startHelp(handoff?: HelpHandoff): Instance {
  let alive = true;
  let qSeq = 0;
  let iSeq = 0;
  let statusText = "";
  let summary = "";
  let hits: Hit[] = [];
  let selected: Hit | null = null;
  let view: View = { s: "none" };

  const statusEl = h("p");
  const summaryEl = h("p");
  const hitsEl = h("ul");
  const resultsEl = h("div", { testid: "results" }, statusEl, summaryEl, hitsEl);
  const itemEl = h("div", { testid: "item" });
  const queryInput = input("query", "Search the help", "", q => onQuery(q));
  const el = h("section", { testid: "help-page" }, h("p", {}, "Search ", queryInput), resultsEl, itemEl);

  function renderResults(): void {
    statusEl.textContent = statusText;
    summaryEl.textContent = summary;
    hitsEl.replaceChildren(
      ...hits.map(hit =>
        h(
          "li",
          {},
          btn(`${selected?.id === hit.id ? "> " : ""}${hit.name}`, "hit", () => pick(hit)),
        ),
      ),
    );
  }

  function renderItem(): void {
    switch (view.s) {
      case "none":
        itemEl.replaceChildren("pick a result");
        return;
      case "loading":
        itemEl.replaceChildren("loading…");
        return;
      case "notfound":
        itemEl.replaceChildren(`item ${view.id} not found`);
        return;
      case "err": {
        const id = view.id;
        itemEl.replaceChildren(`failed: ${view.msg}`, btn("retry", "retry-item", () => loadItem(id)));
        return;
      }
      case "ok":
        itemEl.replaceChildren(h("h3", {}, view.item.name), h("p", {}, view.item.blurb));
        return;
    }
  }

  function onQuery(q: string): void {
    const seq = ++qSeq;
    if (q.length === 0) {
      statusText = "";
      summary = "";
      hits = [];
      renderResults();
      return;
    }
    if (q.length === 1) {
      statusText = `too short: ${q}`;
      summary = "";
      hits = [];
      renderResults();
      return;
    }
    statusText = "searching…";
    renderResults();
    attempt(() => search(q)).then(
      found => {
        if (!alive || seq !== qSeq) return;
        hits = found;
        summary = `${found.length} results for ${q}`;
        statusText = "";
        renderResults();
      },
      e => {
        if (!alive || seq !== qSeq) return;
        hits = [];
        summary = "";
        statusText = `search failed: ${errMsg(e)}`;
        renderResults();
      },
    );
  }

  function pick(hit: Hit): void {
    selected = { id: hit.id, name: hit.name };
    renderResults();
    loadItem(hit.id);
  }

  function loadItem(id: number): void {
    const seq = ++iSeq;
    view = { s: "loading" };
    renderItem();
    attempt(() => fetchItem(id)).then(
      item => {
        if (!alive || seq !== iSeq) return;
        view = item === null ? { s: "notfound", id } : { s: "ok", item };
        renderItem();
      },
      e => {
        if (!alive || seq !== iSeq) return;
        view = { s: "err", id, msg: errMsg(e) };
        renderItem();
      },
    );
  }

  if (handoff) {
    queryInput.value = handoff.query;
    selected = { id: handoff.hit.id, name: handoff.hit.name };
    onQuery(handoff.query);
    loadItem(handoff.hit.id);
  }
  renderResults();
  renderItem();

  return {
    el,
    dispose(): void {
      alive = false;
    },
  };
}
