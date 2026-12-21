import { loadSettings, saveSettings } from "./api.js";
import type { Settings } from "./api.js";
import { button, errorMessage, node, textInput } from "./dom.js";
import type { Page } from "./shell.js";

type LoadState = { kind: "loading" } | { kind: "ok" } | { kind: "error"; message: string };

interface Form {
  name: HTMLInputElement;
  count: HTMLElement;
  nameError: HTMLElement;
  themeLight: HTMLButtonElement;
  themeDark: HTMLButtonElement;
  density: HTMLButtonElement;
  preview: HTMLElement;
  saveError: HTMLElement;
}

const NAME_MAX = 20;

function nameProblem(name: string): string | null {
  if (name.trim() === "") return "Display name is required";
  if (name.length > NAME_MAX) {
    return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  }
  return null;
}

export function createSettingsPage(): Page {
  return new SettingsPage();
}

class SettingsPage implements Page {
  readonly root: HTMLElement;

  private alive = true;
  private readonly loadStatus: HTMLElement;
  private readonly retryLoad: HTMLButtonElement;
  private readonly savedLine: HTMLElement;
  private readonly formBox: HTMLElement;

  private loadToken = 0;
  private loadState: LoadState = { kind: "loading" };
  private saved: Settings | null = null;
  private draft: Settings | null = null;
  private form: Form | null = null;
  private saveToken = 0;
  private saving: Settings | null = null;
  private saveFailure = "";

  constructor() {
    this.root = node("section");
    this.loadStatus = node("p", { testid: "load" });
    this.retryLoad = button("retry-load", "retry", () => void this.fetchSettings());
    this.retryLoad.hidden = true;
    this.savedLine = node("p", { testid: "saved" });
    this.formBox = node("div");
    this.root.append(this.loadStatus, this.retryLoad, this.savedLine, this.formBox);
    void this.fetchSettings();
  }

  dispose(): void {
    this.alive = false;
  }

  private async fetchSettings(): Promise<void> {
    const token = ++this.loadToken;
    this.loadState = { kind: "loading" };
    this.renderLoad();
    try {
      const settings = await loadSettings();
      if (!this.alive || token !== this.loadToken) return;
      this.saved = settings;
      this.draft = { ...settings };
      this.loadState = { kind: "ok" };
      this.buildForm();
    } catch (error) {
      if (!this.alive || token !== this.loadToken) return;
      this.loadState = { kind: "error", message: errorMessage(error) };
    }
    this.renderLoad();
    this.renderSaved();
  }

  private renderLoad(): void {
    const state = this.loadState;
    if (state.kind === "loading") {
      this.loadStatus.textContent = "Loading settings…";
      this.retryLoad.hidden = true;
    } else if (state.kind === "error") {
      this.loadStatus.textContent = `Could not load settings: ${state.message}`;
      this.retryLoad.hidden = false;
    } else {
      this.loadStatus.textContent = "";
      this.retryLoad.hidden = true;
    }
  }

  private renderSaved(): void {
    let text = "";
    if (this.saved !== null) {
      const shown = this.saving ?? this.saved;
      text = `Saved: ${shown.name} · ${shown.theme} · ${shown.density}`;
      if (this.saving !== null) text += " (saving…)";
    }
    this.savedLine.textContent = text;
    if (this.form !== null) this.form.saveError.textContent = this.saveFailure;
  }

  private buildForm(): void {
    const draft = this.draft;
    if (draft === null) return;

    const name = textInput("name", "Display name", draft.name);
    const count = node("p", { testid: "name-count" });
    const nameError = node("p", { testid: "name-error" });
    const themeLight = button("theme-light", "Light", () => this.setTheme("light"));
    const themeDark = button("theme-dark", "Dark", () => this.setTheme("dark"));
    const density = button("density-toggle", "Density", () => this.toggleDensity());
    const preview = node("p", { testid: "preview" });
    const save = button("save", "Save", () => void this.save());
    const saveError = node("p", { testid: "save-error" });

    name.addEventListener("input", () => {
      draft.name = name.value;
      this.renderForm();
    });

    this.formBox.replaceChildren(
      name,
      count,
      nameError,
      themeLight,
      themeDark,
      density,
      preview,
      save,
      saveError,
    );
    this.form = { name, count, nameError, themeLight, themeDark, density, preview, saveError };
    this.renderForm();
  }

  private renderForm(): void {
    const form = this.form;
    const draft = this.draft;
    if (form === null || draft === null) return;
    form.count.textContent = `${draft.name.length}/${NAME_MAX}`;
    form.nameError.textContent = nameProblem(draft.name) ?? "";
    form.themeLight.setAttribute("aria-pressed", String(draft.theme === "light"));
    form.themeDark.setAttribute("aria-pressed", String(draft.theme === "dark"));
    form.density.textContent = `Density: ${draft.density}`;
    form.preview.textContent = `Preview: ${draft.theme} / ${draft.density}`;
  }

  private setTheme(theme: "light" | "dark"): void {
    if (this.draft === null) return;
    this.draft.theme = theme;
    this.renderForm();
  }

  private toggleDensity(): void {
    if (this.draft === null) return;
    this.draft.density = this.draft.density === "comfortable" ? "compact" : "comfortable";
    this.renderForm();
  }

  private async save(): Promise<void> {
    const draft = this.draft;
    if (draft === null || nameProblem(draft.name) !== null) return;
    const payload: Settings = { ...draft };
    const token = ++this.saveToken;
    this.saving = payload;
    this.saveFailure = "";
    this.renderSaved();
    try {
      const saved = await saveSettings({ ...payload });
      if (!this.alive || token !== this.saveToken) return;
      this.saved = saved;
      this.saving = null;
    } catch (error) {
      if (!this.alive || token !== this.saveToken) return;
      this.saving = null;
      this.saveFailure = `Save failed: ${errorMessage(error)}`;
    }
    this.renderSaved();
  }
}
