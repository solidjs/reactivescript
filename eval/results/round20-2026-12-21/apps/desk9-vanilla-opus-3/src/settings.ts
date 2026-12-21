import * as api from "./api.js";
import type { Density, Settings, Theme } from "./api.js";
import { fill, h, message, setText } from "./dom.js";

const MAX_NAME = 20;

const nameLength = (name: string) => Array.from(name).length;

function nameError(name: string): string | null {
  const n = nameLength(name);
  if (name.trim() === "") return "Display name is required";
  if (n > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${n}`;
  return null;
}

const line = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;

export function mountSettings(container: HTMLElement): () => void {
  let alive = true;
  let seq = 0;
  let loadReq = 0;
  let saved: Settings | null = null;
  let savedApplied = 0;
  let saves: { seq: number; s: Settings }[] = [];
  let saveError: string | null = null;
  let draft: Settings | null = null;

  const loadEl = h("div", { testid: "load" });
  const loadSlot = h("div", { cls: "load" });
  const formSlot = h("div");
  fill(container, h("div", { cls: "settings" }, loadSlot, formSlot));

  // form elements, built once
  const savedEl = h("div", { testid: "saved", cls: "saved" });
  const nameInput = h("input", { testid: "name" });
  nameInput.setAttribute("aria-label", "Display name");
  const nameCount = h("span", { testid: "name-count", cls: "muted" });
  const nameErrSlot = h("div");
  const themeLight = h("button", { testid: "theme-light", text: "light", onClick: () => setTheme("light") });
  const themeDark = h("button", { testid: "theme-dark", text: "dark", onClick: () => setTheme("dark") });
  const densityToggle = h("button", { testid: "density-toggle", onClick: toggleDensity });
  const preview = h("div", { testid: "preview", cls: "preview" });
  const saveBtn = h("button", { testid: "save", text: "save", onClick: save });
  const saveErrSlot = h("div");
  const form = h("form", { cls: "form" },
    savedEl,
    h("label", {}, "Display name ", nameInput, " ", nameCount),
    nameErrSlot,
    h("div", { cls: "row" }, "Theme ", themeLight, themeDark),
    h("div", { cls: "row" }, "Density ", densityToggle),
    preview,
    h("div", { cls: "row" }, saveBtn),
    saveErrSlot,
  );
  form.addEventListener("submit", e => {
    e.preventDefault();
    save();
  });
  nameInput.addEventListener("input", () => {
    if (!draft) return;
    draft = { ...draft, name: nameInput.value };
    render();
  });

  function setTheme(theme: Theme) {
    if (!draft) return;
    draft = { ...draft, theme };
    render();
  }

  function toggleDensity() {
    if (!draft) return;
    const density: Density = draft.density === "compact" ? "comfortable" : "compact";
    draft = { ...draft, density };
    render();
  }

  function load() {
    const req = ++loadReq;
    fill(loadSlot, loadEl);
    fill(loadEl, "Loading settings…");
    api.loadSettings().then(
      s => {
        if (!alive || req !== loadReq) return;
        saved = s;
        draft = { ...s };
        nameInput.value = s.name;
        fill(loadSlot);
        fill(formSlot, form);
        render();
      },
      err => {
        if (!alive || req !== loadReq) return;
        fill(loadEl, `Could not load settings: ${message(err)}`);
        fill(loadSlot, loadEl, h("button", { testid: "retry-load", text: "retry", onClick: load }));
      },
    );
  }

  function save() {
    if (!draft || nameError(draft.name) !== null) return;
    const s: Settings = { ...draft };
    const entry = { seq: ++seq, s };
    saves.push(entry);
    saveError = null;
    render();
    api.saveSettings(s).then(
      res => {
        if (!alive) return;
        saves = saves.filter(x => x !== entry);
        if (entry.seq > savedApplied) {
          savedApplied = entry.seq;
          saved = res;
        }
        render();
      },
      err => {
        if (!alive) return;
        saves = saves.filter(x => x !== entry);
        saveError = `Save failed: ${message(err)}`;
        render();
      },
    );
  }

  function render() {
    if (!alive || !draft || !saved) return;
    const pending = saves[saves.length - 1];
    setText(savedEl, pending ? `${line(pending.s)} (saving…)` : line(saved));
    setText(nameCount, `${nameLength(draft.name)}/${MAX_NAME}`);
    const err = nameError(draft.name);
    if (err === null) fill(nameErrSlot);
    else fill(nameErrSlot, h("div", { testid: "name-error", cls: "error", text: err }));
    nameInput.setAttribute("aria-invalid", String(err !== null));
    themeLight.setAttribute("aria-pressed", String(draft.theme === "light"));
    themeDark.setAttribute("aria-pressed", String(draft.theme === "dark"));
    setText(densityToggle, draft.density);
    setText(preview, `Preview: ${draft.theme} / ${draft.density}`);
    saveBtn.setAttribute("aria-disabled", String(err !== null));
    if (saveError === null) fill(saveErrSlot);
    else fill(saveErrSlot, h("div", { testid: "save-error", cls: "error", text: saveError }));
  }

  load();

  return () => {
    alive = false;
  };
}
