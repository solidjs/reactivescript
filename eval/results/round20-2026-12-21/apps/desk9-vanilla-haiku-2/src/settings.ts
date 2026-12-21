import { loadSettings, saveSettings } from "./api.js";
import type { Settings } from "./api.js";
import { h } from "./dom";
import { attempt, messageOf } from "./errors";

const NAME_MAX = 20;

function describe(s: Settings): string {
  return `${s.name} · ${s.theme} · ${s.density}`;
}

/** The problem with a display name, or null when it is valid. */
function nameProblem(raw: string): string | null {
  const name = raw.trim();
  if (name === "") return "Display name is required";
  if (name.length > NAME_MAX) return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  return null;
}

/** The settings page: loads the settings, edits a draft, saves it. */
export function mountSettings(host: HTMLElement): () => void {
  let alive = true;
  let loadGen = 0;
  let saveGen = 0;
  let loadState: "loading" | "ready" | "error" = "loading";
  let loadError = "";
  let saved: Settings | null = null;
  let pending: Settings | null = null;
  let saveError: string | null = null;
  let draft: Settings = { name: "", theme: "light", density: "comfortable" };

  const loadEl = h("div", { testid: "load" });
  const savedEl = h("p", { testid: "saved" });
  const nameInput = h("input", {
    testid: "name",
    onInput: (v) => {
      draft.name = v;
      renderDraft();
    },
  });
  const nameCount = h("span", { testid: "name-count" });
  const nameError = h("p", { testid: "name-error" });
  const themeLight = h("button", { testid: "theme-light", onClick: () => setTheme("light") }, "Light");
  const themeDark = h("button", { testid: "theme-dark", onClick: () => setTheme("dark") }, "Dark");
  const densityBtn = h("button", { testid: "density-toggle", onClick: () => toggleDensity() });
  const preview = h("p", { testid: "preview" });
  const saveBtn = h("button", { testid: "save", onClick: () => save() }, "Save");
  const saveErrEl = h("p", { testid: "save-error" });
  const form = h(
    "div",
    { hidden: true },
    h("label", {}, "Display name ", nameInput),
    nameCount,
    nameError,
    h("div", {}, themeLight, themeDark, densityBtn),
    preview,
    saveBtn,
    saveErrEl,
  );

  host.replaceChildren(loadEl, savedEl, form);

  function render(): void {
    if (!alive) return;
    if (loadState === "loading") {
      loadEl.replaceChildren("Loading settings…");
    } else if (loadState === "error") {
      loadEl.replaceChildren(
        `Could not load settings: ${loadError}`,
        h("button", { testid: "retry-load", onClick: () => load() }, "Retry"),
      );
    } else {
      loadEl.replaceChildren();
    }
    if (saved === null) savedEl.textContent = "";
    else savedEl.textContent = pending !== null ? `Saved: ${describe(pending)} (saving…)` : `Saved: ${describe(saved)}`;
    saveErrEl.textContent = saveError === null ? "" : `Save failed: ${saveError}`;
    form.hidden = loadState !== "ready";
    renderDraft();
  }

  function renderDraft(): void {
    if (!alive) return;
    nameCount.textContent = `${draft.name.trim().length}/${NAME_MAX}`;
    nameError.textContent = nameProblem(draft.name) ?? "";
    themeLight.setAttribute("aria-pressed", String(draft.theme === "light"));
    themeDark.setAttribute("aria-pressed", String(draft.theme === "dark"));
    densityBtn.textContent = `Density: ${draft.density}`;
    preview.textContent = `Preview: ${draft.theme} / ${draft.density}`;
  }

  function setTheme(theme: Settings["theme"]): void {
    draft.theme = theme;
    renderDraft();
  }

  function toggleDensity(): void {
    draft.density = draft.density === "compact" ? "comfortable" : "compact";
    renderDraft();
  }

  function load(): void {
    const gen = ++loadGen;
    loadState = "loading";
    loadError = "";
    render();
    attempt(() => loadSettings()).then(
      (s) => {
        if (!alive || gen !== loadGen) return;
        saved = { ...s };
        draft = { ...s };
        nameInput.value = s.name;
        loadState = "ready";
        render();
      },
      (e: unknown) => {
        if (!alive || gen !== loadGen) return;
        loadState = "error";
        loadError = messageOf(e);
        render();
      },
    );
  }

  function save(): void {
    if (loadState !== "ready" || nameProblem(draft.name) !== null) return;
    const payload: Settings = { name: draft.name.trim(), theme: draft.theme, density: draft.density };
    const gen = ++saveGen;
    pending = payload;
    saveError = null;
    render();
    attempt(() => saveSettings(payload)).then(
      (s) => {
        if (!alive) return;
        saved = { ...s };
        if (gen === saveGen) pending = null;
        render();
      },
      (e: unknown) => {
        if (!alive) return;
        if (gen === saveGen) {
          pending = null;
          saveError = messageOf(e);
        }
        render();
      },
    );
  }

  load();

  return () => {
    alive = false;
  };
}
