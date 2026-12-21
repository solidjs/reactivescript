import { loadSettings, saveSettings } from "./api.js";
import type { Settings } from "./api.js";
import { errMsg, h } from "./dom.js";
import type { Page } from "./shell.js";

const MAX_NAME = 20;

type LoadState = { kind: "loading" } | { kind: "ready" } | { kind: "error"; message: string };

function describe(s: Settings): string {
  return `${s.name} · ${s.theme} · ${s.density}`;
}

function nameProblem(name: string): string {
  if (name.trim() === "") return "Display name is required";
  if (name.length > MAX_NAME) return `Display name must be at most ${MAX_NAME} characters, not ${name.length}`;
  return "";
}

export function settingsPage(host: HTMLElement): Page {
  let alive = true;
  let loadSeq = 0;
  let saveSeq = 0;
  let loadState: LoadState = { kind: "loading" };
  let saved: Settings | null = null; // last settings the server confirmed
  let pending: Settings | null = null; // the latest save still in flight
  let saveError = "";
  let draft: Settings = { name: "", theme: "light", density: "comfortable" };

  const loadLine = h("p", { class: "status", "data-testid": "load", role: "status" });
  const retryLoad = h("button", { type: "button", "data-testid": "retry-load" }, "retry");
  const loadBox = h("div", { class: "load" }, loadLine, retryLoad);
  const savedLine = h("p", { class: "saved", "data-testid": "saved", role: "status" });

  const nameInput = h("input", { type: "text", "data-testid": "name", "aria-label": "Display name", autocomplete: "off" });
  const nameCount = h("span", { class: "count", "data-testid": "name-count" });
  const nameError = h("p", { class: "error", "data-testid": "name-error", role: "alert" });
  const themeLight = h("button", { type: "button", "data-testid": "theme-light" }, "Light");
  const themeDark = h("button", { type: "button", "data-testid": "theme-dark" }, "Dark");
  const densityToggle = h("button", { type: "button", "data-testid": "density-toggle" });
  const preview = h("p", { class: "preview", "data-testid": "preview" });
  const saveBtn = h("button", { type: "button", "data-testid": "save" }, "Save");
  const saveErrorEl = h("p", { class: "error", "data-testid": "save-error", role: "alert" });
  const form = h(
    "div",
    { class: "settings-form", "data-testid": "form" },
    h("label", {}, "Display name ", nameInput, " ", nameCount),
    nameError,
    h("div", { class: "segmented" }, themeLight, themeDark),
    densityToggle,
    preview,
    h("div", { class: "actions" }, saveBtn),
    saveErrorEl,
  );
  form.hidden = true;

  host.replaceChildren(h("div", { class: "settings" }, loadBox, savedLine, form));

  function savedText(): string {
    if (pending !== null) return `Saved: ${describe(pending)} (saving…)`;
    if (saved !== null) return `Saved: ${describe(saved)}`;
    return "";
  }

  function renderDraft(): void {
    nameCount.textContent = `${draft.name.length}/${MAX_NAME}`;
    nameError.textContent = nameProblem(draft.name);
    themeLight.setAttribute("aria-pressed", String(draft.theme === "light"));
    themeDark.setAttribute("aria-pressed", String(draft.theme === "dark"));
    densityToggle.textContent = `Density: ${draft.density}`;
    preview.textContent = `Preview: ${draft.theme} / ${draft.density}`;
  }

  function renderAll(): void {
    loadLine.textContent =
      loadState.kind === "loading"
        ? "Loading settings…"
        : loadState.kind === "error"
          ? `Could not load settings: ${loadState.message}`
          : "";
    retryLoad.hidden = loadState.kind !== "error";
    form.hidden = loadState.kind !== "ready";
    savedLine.textContent = savedText();
    saveErrorEl.textContent = saveError;
    renderDraft();
  }

  function load(): void {
    const my = ++loadSeq;
    loadState = { kind: "loading" };
    renderAll();
    loadSettings().then(
      (loaded) => {
        if (!alive || my !== loadSeq) return;
        saved = loaded;
        draft = { name: loaded.name, theme: loaded.theme, density: loaded.density };
        nameInput.value = draft.name;
        loadState = { kind: "ready" };
        renderAll();
      },
      (e: unknown) => {
        if (!alive || my !== loadSeq) return;
        loadState = { kind: "error", message: errMsg(e) };
        renderAll();
      },
    );
  }

  function save(): void {
    if (loadState.kind !== "ready" || nameProblem(draft.name) !== "") return;
    const payload: Settings = { name: draft.name, theme: draft.theme, density: draft.density };
    const my = ++saveSeq;
    pending = payload;
    saveError = "";
    renderAll();
    saveSettings(payload).then(
      (confirmed) => {
        if (!alive) return;
        saved = confirmed;
        if (my === saveSeq) pending = null;
        renderAll();
      },
      (e: unknown) => {
        if (!alive || my !== saveSeq) return;
        pending = null;
        saveError = `Save failed: ${errMsg(e)}`;
        renderAll();
      },
    );
  }

  retryLoad.addEventListener("click", () => load());
  nameInput.addEventListener("input", () => {
    draft.name = nameInput.value;
    renderDraft();
  });
  themeLight.addEventListener("click", () => {
    draft.theme = "light";
    renderDraft();
  });
  themeDark.addEventListener("click", () => {
    draft.theme = "dark";
    renderDraft();
  });
  densityToggle.addEventListener("click", () => {
    draft.density = draft.density === "compact" ? "comfortable" : "compact";
    renderDraft();
  });
  saveBtn.addEventListener("click", () => save());

  renderAll();
  load();

  return {
    dispose() {
      alive = false;
    },
  };
}
