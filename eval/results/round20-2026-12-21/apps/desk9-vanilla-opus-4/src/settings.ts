import * as api from "./api.js";
import type { Settings, Theme } from "./api.js";
import { el, errorMessage, fill, input, type Page } from "./dom.js";

const MAX = 20;

export function mountSettings(): Page {
  let alive = true;
  let loadReq = 0;
  let saved: Settings | null = null;
  let draft: Settings | null = null;
  let saveSeq = 0;
  let pending: { seq: number; s: Settings }[] = [];
  let savedSeq = -1;
  let saveError: string | null = null;

  const loadBox = el("div", { testid: "load" });
  const body = el("div", { className: "settings-body" });
  const root = el("section", { className: "page settings" }, loadBox, body);

  let nameInput: HTMLInputElement | null = null;
  const savedLine = el("p", { testid: "saved" });
  const count = el("span", { testid: "name-count" });
  const nameError = el("p", { testid: "name-error", className: "error" });
  const preview = el("p", { testid: "preview" });
  const saveErrorBox = el("p", { testid: "save-error", className: "error" });
  const themeLight = el("button", { testid: "theme-light", text: "light", onClick: () => setTheme("light") });
  const themeDark = el("button", { testid: "theme-dark", text: "dark", onClick: () => setTheme("dark") });
  const densityBtn = el("button", { testid: "density-toggle", onClick: toggleDensity });

  function nameProblem(name: string): string | null {
    if (!name.trim()) return "Display name is required";
    if (name.length > MAX) return `Display name must be at most ${MAX} characters, not ${name.length}`;
    return null;
  }

  function load(): void {
    const req = ++loadReq;
    fill(loadBox, "Loading settings…");
    loadBox.hidden = false;
    api.loadSettings().then(
      s => {
        if (!alive || req !== loadReq) return;
        saved = { ...s };
        draft = { ...s };
        fill(loadBox);
        loadBox.hidden = true;
        buildForm();
      },
      (e: unknown) => {
        if (!alive || req !== loadReq) return;
        fill(loadBox,
          el("span", { className: "error", text: `Could not load settings: ${errorMessage(e)}` }),
          " ",
          el("button", { testid: "retry-load", text: "retry", onClick: load }),
        );
      },
    );
  }

  function buildForm(): void {
    if (!draft) return;
    nameInput = input("name", draft.name, v => { if (draft) { draft.name = v; render(); } }, "Display name");
    fill(body,
      savedLine,
      el("label", {}, "Display name ", nameInput, " ", count),
      nameError,
      el("div", { className: "theme" }, "Theme ", themeLight, themeDark),
      el("div", {}, "Density ", densityBtn),
      preview,
      el("button", { testid: "save", text: "save", onClick: save }),
      saveErrorBox,
    );
    render();
  }

  function setTheme(t: Theme): void {
    if (!draft) return;
    draft.theme = t;
    render();
  }

  function toggleDensity(): void {
    if (!draft) return;
    draft.density = draft.density === "compact" ? "comfortable" : "compact";
    render();
  }

  function save(): void {
    if (!draft || nameProblem(draft.name)) return;
    const s: Settings = { ...draft };
    const seq = ++saveSeq;
    pending.push({ seq, s });
    saveError = null;
    render();
    api.saveSettings(s).then(
      res => {
        if (!alive) return;
        pending = pending.filter(p => p.seq !== seq);
        if (seq > savedSeq) {
          savedSeq = seq;
          saved = res && typeof res.name === "string" ? { name: res.name, theme: res.theme, density: res.density } : s;
        }
        render();
      },
      (e: unknown) => {
        if (!alive) return;
        pending = pending.filter(p => p.seq !== seq);
        if (seq === saveSeq) saveError = errorMessage(e);
        render();
      },
    );
  }

  const line = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;

  function render(): void {
    if (!draft || !saved) return;
    const latest = pending.length ? pending[pending.length - 1] : null;
    savedLine.textContent = latest ? `${line(latest.s)} (saving…)` : line(saved);
    count.textContent = `${draft.name.length}/${MAX}`;
    const problem = nameProblem(draft.name);
    nameError.textContent = problem ?? "";
    nameError.hidden = !problem;
    if (nameInput) nameInput.setAttribute("aria-invalid", String(!!problem));
    themeLight.setAttribute("aria-pressed", String(draft.theme === "light"));
    themeDark.setAttribute("aria-pressed", String(draft.theme === "dark"));
    densityBtn.textContent = `density: ${draft.density}`;
    preview.textContent = `Preview: ${draft.theme} / ${draft.density}`;
    saveErrorBox.textContent = saveError !== null ? `Save failed: ${saveError}` : "";
    saveErrorBox.hidden = saveError === null;
  }

  load();
  return { root, dispose() { alive = false; } };
}
