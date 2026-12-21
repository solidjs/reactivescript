import * as api from "./api.js";
import type { Density, Settings, Theme } from "./api.js";
import { el, errMsg, setChildren, setText } from "./dom.js";

const MAX = 20;

export function mountSettings(container: HTMLElement): () => void {
  let alive = true;
  let loadSeq = 0;
  let loaded = false;
  let saved: Settings | null = null;
  let savedSeq = 0;
  let draft: Settings = { name: "", theme: "light", density: "comfortable" };
  let saving: { seq: number; s: Settings } | null = null;
  let saveSeq = 0;
  let saveError: string | null = null;

  const loadEl = el("div", { testid: "load", class: "load" });
  const savedEl = el("div", { testid: "saved", class: "saved" });
  const nameInput = el("input", {
    testid: "name",
    type: "text",
    "aria-label": "Display name",
    oninput: () => {
      draft = { ...draft, name: nameInput.value };
      render();
    },
  });
  const nameCount = el("span", { testid: "name-count", class: "count" });
  const nameError = el("div", { testid: "name-error", class: "error", role: "alert" });
  const themeLight = el("button", { testid: "theme-light", type: "button", onclick: () => setTheme("light") }, "light");
  const themeDark = el("button", { testid: "theme-dark", type: "button", onclick: () => setTheme("dark") }, "dark");
  const densityToggle = el("button", {
    testid: "density-toggle",
    type: "button",
    onclick: () => {
      const d: Density = draft.density === "compact" ? "comfortable" : "compact";
      draft = { ...draft, density: d };
      render();
    },
  });
  const preview = el("div", { testid: "preview", class: "preview" });
  const saveBtn = el("button", { testid: "save", type: "button", onclick: () => save() }, "save");
  const saveErrorEl = el("div", { testid: "save-error", class: "error", role: "alert" });

  const form = el("form", { class: "settings-form", onsubmit: (e: Event) => { e.preventDefault(); save(); } },
    el("label", {}, "Display name ", nameInput, " ", nameCount),
    nameError,
    el("div", { role: "group", "aria-label": "Theme" }, themeLight, themeDark),
    el("div", {}, "Density ", densityToggle),
    preview,
    saveBtn,
    saveErrorEl,
  );

  const section = el("section", { class: "settings" });
  container.appendChild(section);

  function setTheme(t: Theme): void {
    draft = { ...draft, theme: t };
    render();
  }

  function nameProblem(name: string): string | null {
    if (name.trim().length === 0) return "Display name is required";
    if (name.length > MAX) return `Display name must be at most ${MAX} characters, not ${name.length}`;
    return null;
  }

  function load(): void {
    const s = ++loadSeq;
    setChildren(section, loadEl);
    setChildren(loadEl, "Loading settings…");
    api.loadSettings().then(
      st => {
        if (!alive || s !== loadSeq) return;
        loaded = true;
        saved = { name: st.name, theme: st.theme, density: st.density };
        draft = { ...saved };
        nameInput.value = draft.name;
        setChildren(section, savedEl, form);
        render();
      },
      e => {
        if (!alive || s !== loadSeq) return;
        setChildren(
          loadEl,
          el("div", { class: "error" }, `Could not load settings: ${errMsg(e)}`),
          el("button", { testid: "retry-load", type: "button", onclick: () => load() }, "retry"),
        );
      },
    );
  }

  function save(): void {
    if (!loaded || nameProblem(draft.name) !== null) return;
    const s = ++saveSeq;
    const values: Settings = { ...draft };
    saving = { seq: s, s: values };
    saveError = null;
    render();
    api.saveSettings(values).then(
      r => {
        if (!alive) return;
        if (s > savedSeq) {
          savedSeq = s;
          saved = r && typeof r.name === "string" ? { name: r.name, theme: r.theme, density: r.density } : values;
        }
        if (saving && saving.seq === s) saving = null;
        render();
      },
      e => {
        if (!alive) return;
        if (saving && saving.seq === s) {
          saving = null;
          saveError = errMsg(e);
        }
        render();
      },
    );
  }

  const line = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`;

  function render(): void {
    if (!alive || !loaded) return;
    setText(savedEl, saving ? `${line(saving.s)} (saving…)` : saved ? line(saved) : "");
    setText(nameCount, `${draft.name.length}/${MAX}`);
    const problem = nameProblem(draft.name);
    nameError.hidden = problem === null;
    setText(nameError, problem ?? "");
    nameInput.setAttribute("aria-invalid", String(problem !== null));
    themeLight.setAttribute("aria-pressed", String(draft.theme === "light"));
    themeDark.setAttribute("aria-pressed", String(draft.theme === "dark"));
    setText(densityToggle, draft.density);
    setText(preview, `Preview: ${draft.theme} / ${draft.density}`);
    saveErrorEl.hidden = saveError === null;
    setText(saveErrorEl, saveError === null ? "" : `Save failed: ${saveError}`);
  }

  load();

  return () => {
    alive = false;
  };
}
