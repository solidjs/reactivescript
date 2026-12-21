import * as api from "./api.js";
import type { Settings, Theme, Density } from "./api.js";
import { h, input, setText, errMsg, type Page } from "./dom.js";

const MAX_NAME = 20;

export function settingsPage(): Page {
  let alive = true;
  let loadToken = 0;
  let loaded = false;
  let seq = 0;
  let confirmed: { seq: number; s: Settings } | null = null;
  let pending: { seq: number; s: Settings }[] = [];
  let lastSaveSeq = 0;
  let saveError: string | null = null;
  const draft: Settings = { name: "", theme: "light", density: "comfortable" };

  const loadEl = h("div", { testid: "load" });
  const formSlot = h("div");
  const root = h("div", { cls: "settings" }, loadEl, formSlot);

  // form elements, built once loaded
  const savedEl = h("p", { testid: "saved" });
  const nameInput = input("name", "", v => { draft.name = v; renderForm(); });
  const nameCount = h("span", { testid: "name-count" });
  const nameErrSlot = h("div");
  const preview = h("p", { testid: "preview" });
  const densityBtn = h("button", { testid: "density-toggle", onClick: () => {
    draft.density = draft.density === "comfortable" ? "compact" : "comfortable"; renderForm();
  } });
  const themeBtn = (t: Theme) => h("button", { testid: `theme-${t}`, text: t, onClick: () => { draft.theme = t; renderForm(); } });
  const saveErrSlot = h("div");
  const form = h("div", { cls: "form" },
    savedEl,
    h("label", {}, "display name ", nameInput, " ", nameCount),
    nameErrSlot,
    h("div", {}, "theme ", themeBtn("light"), themeBtn("dark")),
    h("div", {}, densityBtn),
    preview,
    h("button", { testid: "save", text: "save", onClick: save }),
    saveErrSlot,
  );

  function nameError(): string | null {
    const n = draft.name;
    if (n.trim().length === 0) return "Display name is required";
    if (n.length > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${n.length}`;
    return null;
  }

  const line = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;

  function load() {
    const token = ++loadToken;
    loadEl.replaceChildren("Loading settings…");
    api.loadSettings().then(
      s => {
        if (!alive || token !== loadToken) return;
        loaded = true;
        confirmed = { seq: ++seq, s };
        draft.name = s.name; draft.theme = s.theme; draft.density = s.density;
        nameInput.value = s.name;
        loadEl.replaceChildren();
        loadEl.hidden = true;
        formSlot.replaceChildren(form);
        renderForm();
      },
      e => {
        if (!alive || token !== loadToken) return;
        loadEl.replaceChildren(
          `Could not load settings: ${errMsg(e)} `,
          h("button", { testid: "retry-load", text: "retry", onClick: () => load() }),
        );
      },
    );
  }

  function save() {
    if (!loaded || nameError()) return;
    const s: Settings = { name: draft.name, theme: draft.theme, density: draft.density };
    const my = ++seq;
    lastSaveSeq = my;
    pending.push({ seq: my, s });
    saveError = null;
    api.saveSettings(s).then(
      r => {
        if (!alive) return;
        pending = pending.filter(p => p.seq !== my);
        if (!confirmed || confirmed.seq < my) confirmed = { seq: my, s: r ?? s };
        renderForm();
      },
      e => {
        if (!alive) return;
        pending = pending.filter(p => p.seq !== my);
        if (my === lastSaveSeq) saveError = `Save failed: ${errMsg(e)}`;
        renderForm();
      },
    );
    renderForm();
  }

  function renderForm() {
    if (!alive || !loaded) return;
    const latest = pending.reduce<{ seq: number; s: Settings } | null>((a, b) => (!a || b.seq > a.seq ? b : a), null);
    if (latest && (!confirmed || latest.seq > confirmed.seq)) setText(savedEl, `${line(latest.s)} (saving…)`);
    else if (confirmed) setText(savedEl, line(confirmed.s));
    setText(nameCount, `${draft.name.length}/${MAX_NAME}`);
    const err = nameError();
    nameErrSlot.replaceChildren();
    if (err) nameErrSlot.append(h("p", { testid: "name-error", cls: "error", text: err }));
    nameInput.setAttribute("aria-invalid", err ? "true" : "false");
    setText(densityBtn, `density: ${draft.density}`);
    setText(preview, `Preview: ${draft.theme} / ${draft.density}`);
    saveErrSlot.replaceChildren();
    if (saveError) saveErrSlot.append(h("p", { testid: "save-error", cls: "error", text: saveError }));
  }

  load();
  return { el: root, dispose() { alive = false; } };
}
