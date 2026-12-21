import { loadSettings, saveSettings } from "./api.js";
import type { Settings } from "./api.js";
import { button, errMsg, h, textInput } from "./dom.js";

const NAME_MAX = 20;

function nameProblem(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > NAME_MAX) return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  return null;
}

function describe(s: Settings): string {
  return `${s.name} · ${s.theme} · ${s.density}`;
}

export function mountSettings(host: HTMLElement): () => void {
  let alive = true;
  let loadSeq = 0;
  let saveSeq = 0;
  let committed: Settings | null = null; // the last settings the server answered with
  let draft: Settings | null = null; // the user's draft, filled from the loaded settings
  let pending: Settings | null = null; // the settings currently being saved
  let saveError = "";

  const loadEl = h("p", { "data-testid": "load", class: "status" });
  const savedEl = h("p", { "data-testid": "saved", class: "saved" });

  const nameInput = textInput("name", "Display name");
  const nameCount = h("span", { "data-testid": "name-count" });
  const nameError = h("p", { "data-testid": "name-error", class: "error" });
  const themeLight = button("theme-light", "light", () => setTheme("light"));
  const themeDark = button("theme-dark", "dark", () => setTheme("dark"));
  const densityToggle = button("density-toggle", "", () => toggleDensity());
  const preview = h("p", { "data-testid": "preview" });
  const saveBtn = button("save", "Save", () => save());
  const saveErrorEl = h("p", { "data-testid": "save-error", class: "error" });

  const form = h(
    "div",
    { "data-testid": "form", class: "form" },
    h("div", {}, h("label", {}, "Display name ", nameInput), " ", nameCount),
    nameError,
    h("div", {}, "Theme ", themeLight, themeDark),
    h("div", {}, densityToggle),
    preview,
    h("div", {}, saveBtn),
    saveErrorEl,
  );
  form.hidden = true;

  nameInput.addEventListener("input", () => {
    if (draft === null) return;
    draft.name = nameInput.value;
    render();
  });

  host.replaceChildren(h("h2", {}, "Settings"), loadEl, savedEl, form);

  function renderSaved(): void {
    if (pending !== null) savedEl.textContent = `Saved: ${describe(pending)} (saving…)`;
    else if (committed !== null) savedEl.textContent = `Saved: ${describe(committed)}`;
    else savedEl.textContent = "";
  }

  function render(): void {
    renderSaved();
    const d = draft;
    if (d === null) return;
    nameCount.textContent = `${d.name.length}/${NAME_MAX}`;
    nameError.textContent = nameProblem(d.name) ?? "";
    themeLight.setAttribute("aria-pressed", String(d.theme === "light"));
    themeDark.setAttribute("aria-pressed", String(d.theme === "dark"));
    densityToggle.textContent = `density: ${d.density}`;
    preview.textContent = `Preview: ${d.theme} / ${d.density}`;
    saveErrorEl.textContent = saveError;
  }

  function showLoading(): void {
    loadEl.textContent = "Loading settings…";
  }

  function showLoadError(message: string): void {
    loadEl.replaceChildren(`Could not load settings: ${message}`, " ", button("retry-load", "Retry", () => load()));
  }

  function load(): void {
    const seq = ++loadSeq;
    showLoading();
    loadSettings().then(
      (s) => {
        if (!alive || seq !== loadSeq) return;
        const d: Settings = { ...s };
        committed = s;
        draft = d;
        nameInput.value = d.name;
        form.hidden = false;
        loadEl.textContent = "";
        render();
      },
      (e: unknown) => {
        if (!alive || seq !== loadSeq) return;
        showLoadError(errMsg(e));
      },
    );
  }

  function setTheme(theme: "light" | "dark"): void {
    if (draft === null) return;
    draft.theme = theme;
    render();
  }

  function toggleDensity(): void {
    if (draft === null) return;
    draft.density = draft.density === "compact" ? "comfortable" : "compact";
    render();
  }

  function save(): void {
    const d = draft;
    if (d === null || nameProblem(d.name) !== null) return;
    const snapshot: Settings = { ...d };
    const seq = ++saveSeq;
    pending = snapshot;
    saveError = "";
    render();
    saveSettings(snapshot).then(
      (saved) => {
        if (!alive || seq !== saveSeq) return;
        committed = saved;
        pending = null;
        render();
      },
      (e: unknown) => {
        if (!alive || seq !== saveSeq) return;
        pending = null;
        saveError = `Save failed: ${errMsg(e)}`;
        render();
      },
    );
  }

  load();

  return () => {
    alive = false;
  };
}
