import { loadSettings, saveSettings } from "./api.js";
import type { Settings, Theme, Density } from "./api";
import { h, replace, errMsg, charLength, setMessage } from "./dom.js";

const MAX_NAME = 20;

function line(s: Settings): string {
  return `Saved: ${s.name} · ${s.theme} · ${s.density}`;
}

function nameError(name: string): string {
  const n = charLength(name);
  if (name.trim() === "") return "Display name is required";
  if (n > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${n}`;
  return "";
}

export function mountSettings(host: HTMLElement): () => void {
  let alive = true;
  let loadToken = 0;
  let saved: Settings | null = null;
  let savedSeq = 0;
  let saveSeq = 0;
  const saving: { seq: number; s: Settings }[] = [];
  let saveError = "";
  let draft: Settings = { name: "", theme: "light", density: "comfortable" };

  const loadEl = h("div", { testid: "load", "aria-live": "polite" });
  const formHost = h("div");
  host.appendChild(h("div", { class: "settings" }, loadEl, formHost));

  // The form, built once the settings have loaded.
  const savedEl = h("p", { testid: "saved", "aria-live": "polite" });
  const saveErrorEl = h("p", { testid: "save-error", class: "error", role: "alert" });
  const nameInput = h("input", { type: "text", testid: "name", id: "settings-name", autocomplete: "off" });
  const nameCount = h("span", { testid: "name-count", class: "muted" });
  const nameErrorEl = h("p", { testid: "name-error", class: "error" });
  const themeLight = h("button", { type: "button", testid: "theme-light" }, "Light");
  const themeDark = h("button", { type: "button", testid: "theme-dark" }, "Dark");
  const densityToggle = h("button", { type: "button", testid: "density-toggle" });
  const preview = h("p", { testid: "preview" });
  const saveBtn = h("button", { type: "button", testid: "save" }, "Save");

  function renderSaved() {
    const latest = saving[saving.length - 1];
    const text = latest ? `${line(latest.s)} (saving…)` : saved ? line(saved) : "";
    savedEl.textContent = text;
    setMessage(saveErrorEl, saveError);
  }

  function renderDraft() {
    const n = charLength(draft.name);
    nameCount.textContent = `${n}/${MAX_NAME}`;
    const err = nameError(draft.name);
    setMessage(nameErrorEl, err);
    nameInput.setAttribute("aria-invalid", String(err !== ""));
    themeLight.setAttribute("aria-pressed", String(draft.theme === "light"));
    themeDark.setAttribute("aria-pressed", String(draft.theme === "dark"));
    densityToggle.textContent = `Density: ${draft.density}`;
    preview.textContent = `Preview: ${draft.theme} / ${draft.density}`;
  }

  function showForm() {
    replace(
      formHost,
      savedEl,
      saveErrorEl,
      h(
        "div",
        { class: "controls" },
        h("label", { for: "settings-name" }, "Display name"),
        nameInput,
        nameCount,
      ),
      nameErrorEl,
      h("div", { class: "controls" }, h("span", {}, "Theme"), themeLight, themeDark),
      h("div", { class: "controls" }, densityToggle),
      preview,
      h("div", { class: "controls" }, saveBtn),
    );
    nameInput.value = draft.name;
    renderSaved();
    renderDraft();
  }

  function load() {
    const token = ++loadToken;
    replace(loadEl, h("p", { class: "muted" }, "Loading settings…"));
    loadEl.hidden = false;
    loadSettings().then(
      s => {
        if (!alive || token !== loadToken) return;
        saved = s;
        draft = { name: s.name, theme: s.theme, density: s.density };
        replace(loadEl);
        loadEl.hidden = true;
        showForm();
      },
      e => {
        if (!alive || token !== loadToken) return;
        replace(
          loadEl,
          h("p", { class: "error" }, `Could not load settings: ${errMsg(e)}`),
          h("button", { type: "button", testid: "retry-load", onclick: load }, "retry"),
        );
      },
    );
  }

  nameInput.addEventListener("input", () => {
    draft = { ...draft, name: nameInput.value };
    renderDraft();
  });
  const setTheme = (t: Theme) => {
    draft = { ...draft, theme: t };
    renderDraft();
  };
  themeLight.addEventListener("click", () => setTheme("light"));
  themeDark.addEventListener("click", () => setTheme("dark"));
  densityToggle.addEventListener("click", () => {
    const d: Density = draft.density === "comfortable" ? "compact" : "comfortable";
    draft = { ...draft, density: d };
    renderDraft();
  });

  saveBtn.addEventListener("click", () => {
    if (nameError(draft.name) !== "") return;
    const s: Settings = { name: draft.name, theme: draft.theme, density: draft.density };
    const seq = ++saveSeq;
    saving.push({ seq, s });
    saveError = "";
    renderSaved();
    const done = () => {
      const i = saving.findIndex(p => p.seq === seq);
      if (i >= 0) saving.splice(i, 1);
    };
    saveSettings(s).then(
      answer => {
        if (!alive) return;
        done();
        if (seq > savedSeq) {
          saved = answer;
          savedSeq = seq;
        }
        renderSaved();
      },
      e => {
        if (!alive) return;
        done();
        if (seq === saveSeq) saveError = `Save failed: ${errMsg(e)}`;
        renderSaved();
      },
    );
  });

  load();

  return () => {
    alive = false;
  };
}
