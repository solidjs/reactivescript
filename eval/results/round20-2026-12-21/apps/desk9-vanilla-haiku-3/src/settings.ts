import { loadSettings, saveSettings } from "./api.js";
import type { Settings, Theme } from "./api.js";
import { attempt, messageOf } from "./app.js";
import { h } from "./dom.js";

const MAX_NAME = 20;

function nameProblem(name: string): string {
  if (name.trim() === "") return "Display name is required";
  if (name.length > MAX_NAME) {
    return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
  }
  return "";
}

function line(s: Settings): string {
  return `${s.name} · ${s.theme} · ${s.density}`;
}

/** The settings page. Loads on open; the draft is the user's own copy of the loaded settings. */
export function mountSettings(container: HTMLElement): () => void {
  let alive = true;
  let loadStatus: "loading" | "ready" | "error" = "loading";
  let loadError = "";
  let saved: Settings | null = null;
  let saving: Settings | null = null;
  let saveSeq = 0;
  let saveError = "";
  let draft: Settings | null = null;

  const loadEl = h("p", { testid: "load", cls: "status" });
  const retryLoad = h("button", { testid: "retry-load", text: "retry", onClick: () => load() });
  const savedEl = h("p", { testid: "saved" });

  const nameInput = h("input", {
    testid: "name",
    attrs: { type: "text", "aria-label": "Display name" },
    onInput: () => onName(),
  });
  const nameCount = h("span", { testid: "name-count" });
  const nameError = h("p", { testid: "name-error", cls: "error" });
  const themeLight = h("button", { testid: "theme-light", text: "Light", onClick: () => setTheme("light") });
  const themeDark = h("button", { testid: "theme-dark", text: "Dark", onClick: () => setTheme("dark") });
  const densityBtn = h("button", { testid: "density-toggle", onClick: () => toggleDensity() });
  const preview = h("p", { testid: "preview" });
  const saveBtn = h("button", { testid: "save", text: "Save", onClick: () => save() });
  const saveErrorEl = h("p", { testid: "save-error", cls: "error" });

  const form = h(
    "section",
    { testid: "form", cls: "panel" },
    h("label", {}, "Display name ", nameInput, " ", nameCount),
    nameError,
    h("div", { cls: "row" }, themeLight, themeDark, densityBtn),
    preview,
    h("div", { cls: "row" }, saveBtn),
    saveErrorEl,
  );
  container.append(loadEl, retryLoad, savedEl, form);

  function onName(): void {
    if (draft === null) return;
    draft.name = nameInput.value;
    render();
  }

  function setTheme(theme: Theme): void {
    if (draft === null) return;
    draft.theme = theme;
    render();
  }

  function toggleDensity(): void {
    if (draft === null) return;
    draft.density = draft.density === "compact" ? "comfortable" : "compact";
    render();
  }

  function render(): void {
    if (!alive) return;
    loadEl.textContent =
      loadStatus === "loading"
        ? "Loading settings…"
        : loadStatus === "error"
          ? `Could not load settings: ${loadError}`
          : "";
    retryLoad.hidden = loadStatus !== "error";
    form.hidden = draft === null;

    if (saved === null) savedEl.textContent = "";
    else if (saving !== null) savedEl.textContent = `Saved: ${line(saving)} (saving…)`;
    else savedEl.textContent = `Saved: ${line(saved)}`;
    saveErrorEl.textContent = saveError;

    if (draft !== null) {
      nameCount.textContent = `${draft.name.length}/${MAX_NAME}`;
      nameError.textContent = nameProblem(draft.name);
      themeLight.setAttribute("aria-pressed", String(draft.theme === "light"));
      themeDark.setAttribute("aria-pressed", String(draft.theme === "dark"));
      densityBtn.textContent = `Density: ${draft.density}`;
      preview.textContent = `Preview: ${draft.theme} / ${draft.density}`;
    }
  }

  function load(): void {
    loadStatus = "loading";
    loadError = "";
    render();
    attempt(() => loadSettings()).then(
      (s) => {
        if (!alive) return;
        loadStatus = "ready";
        saved = s;
        saving = null;
        draft = { ...s };
        nameInput.value = s.name;
        render();
      },
      (e: unknown) => {
        if (!alive) return;
        loadStatus = "error";
        loadError = messageOf(e);
        render();
      },
    );
  }

  function save(): void {
    if (draft === null || nameProblem(draft.name) !== "") return;
    const s: Settings = { ...draft };
    const seq = ++saveSeq;
    saving = s;
    saveError = "";
    render();
    attempt(() => saveSettings(s)).then(
      (answer) => {
        if (!alive || seq !== saveSeq) return;
        saved = answer;
        saving = null;
        render();
      },
      (e: unknown) => {
        if (!alive || seq !== saveSeq) return;
        saving = null;
        saveError = `Save failed: ${messageOf(e)}`;
        render();
      },
    );
  }

  load();

  return () => {
    alive = false;
  };
}
