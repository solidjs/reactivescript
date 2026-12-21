import * as api from "./api.js";
import type { Settings, Theme } from "./api.js";
import type { Page } from "./context.js";
import { button, el, errorMessage, fill, textInput } from "./dom.js";

const MAX_NAME = 20;

type Pending = { seq: number; settings: Settings };

export function mountSettings(root: HTMLElement): Page {
  let alive = true;
  let seq = 0;
  let loadReq = 0;

  let saved: Settings | null = null;
  /** saves in flight, in start order; the latest one is what the saved line shows */
  let pending: Pending[] = [];
  let savedSeq = 0;
  let saveError = "";
  let draft: Settings = { name: "", theme: "light", density: "comfortable" };

  const load = el("div", { testid: "load", "aria-live": "polite" });
  const form = el("div");
  fill(root, el("section", {}, load, form));

  function loadSettings(): void {
    const mine = ++loadReq;
    fill(load, el("p", { class: "muted" }, "Loading settings…"));
    fill(form);
    api.loadSettings().then(
      s => {
        if (!alive || mine !== loadReq) return;
        fill(load);
        saved = { ...s };
        draft = { ...s };
        buildForm();
      },
      err => {
        if (!alive || mine !== loadReq) return;
        fill(
          load,
          el("p", { class: "error" }, `Could not load settings: ${errorMessage(err)}`),
          button("retry-load", "retry", loadSettings),
        );
      },
    );
  }

  const nameError = (name: string): string => {
    if (name.trim().length === 0) return "Display name is required";
    if (name.length > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
    return "";
  };

  function buildForm(): void {
    const savedLine = el("p", { testid: "saved" });
    const saveErrorBox = el("p", { testid: "save-error", class: "error", role: "alert" });
    const name = textInput("name", draft.name, "Display name");
    const count = el("span", { testid: "name-count", class: "muted" });
    const error = el("p", { testid: "name-error", class: "error" });
    const light = button("theme-light", "light", () => setTheme("light"));
    const dark = button("theme-dark", "dark", () => setTheme("dark"));
    const density = button("density-toggle", "", () => {
      draft = { ...draft, density: draft.density === "compact" ? "comfortable" : "compact" };
      renderDraft();
    });
    const preview = el("p", { testid: "preview" });
    const save = button("save", "save", startSave);

    fill(
      form,
      savedLine,
      el("div", { class: "section" }, el("label", {}, "Display name ", name), " ", count, error),
      el("div", { class: "section" }, "Theme ", light, " ", dark),
      el("div", { class: "section" }, density),
      preview,
      save,
      saveErrorBox,
    );

    name.addEventListener("input", () => {
      draft = { ...draft, name: name.value };
      renderDraft();
    });
    name.addEventListener("keydown", e => {
      if (e.key === "Enter" && !e.isComposing) startSave();
    });

    function setTheme(t: Theme): void {
      draft = { ...draft, theme: t };
      renderDraft();
    }

    function renderDraft(): void {
      count.textContent = `${draft.name.length}/${MAX_NAME}`;
      const msg = nameError(draft.name);
      error.textContent = msg;
      name.setAttribute("aria-invalid", String(msg !== ""));
      light.setAttribute("aria-pressed", String(draft.theme === "light"));
      dark.setAttribute("aria-pressed", String(draft.theme === "dark"));
      density.textContent = `density: ${draft.density}`;
      preview.textContent = `Preview: ${draft.theme} / ${draft.density}`;
    }

    function renderSaved(): void {
      const latest = pending[pending.length - 1];
      const s = latest ? latest.settings : saved;
      savedLine.textContent = s ? `Saved: ${s.name} · ${s.theme} · ${s.density}${latest ? " (saving…)" : ""}` : "";
      saveErrorBox.textContent = saveError;
    }

    function startSave(): void {
      if (nameError(draft.name)) return;
      const settings: Settings = { ...draft };
      const p: Pending = { seq: ++seq, settings };
      pending.push(p);
      saveError = "";
      renderSaved();
      api.saveSettings(settings).then(
        result => {
          if (!alive) return;
          pending = pending.filter(x => x !== p);
          if (p.seq > savedSeq) {
            savedSeq = p.seq;
            saved = result ? { ...result } : settings;
          }
          renderSaved();
        },
        err => {
          if (!alive) return;
          pending = pending.filter(x => x !== p);
          saveError = `Save failed: ${errorMessage(err)}`;
          renderSaved();
        },
      );
    }

    renderDraft();
    renderSaved();
  }

  loadSettings();

  return {
    dispose() {
      alive = false;
    },
  };
}

