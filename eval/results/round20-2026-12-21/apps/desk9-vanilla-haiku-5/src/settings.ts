import { loadSettings, saveSettings } from "./api.js";
import { attempt, btn, errMsg, h, input } from "./dom.js";
import type { Instance } from "./shell.js";

type Theme = "light" | "dark";
type Density = "comfortable" | "compact";
interface Settings {
  name: string;
  theme: Theme;
  density: Density;
}
type LoadState = { s: "loading" } | { s: "err"; msg: string } | { s: "ok" };

const NAME_MAX = 20;

function fmt(s: Settings): string {
  return `${s.name} · ${s.theme} · ${s.density}`;
}

function nameProblem(name: string): string {
  if (name.trim() === "") return "Display name is required";
  if (name.length > NAME_MAX) return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`;
  return "";
}

export function startSettings(): Instance {
  let alive = true;
  let loadSeq = 0;
  let saveSeq = 0;
  let loadState: LoadState = { s: "loading" };
  let saved: Settings | null = null;
  let savingFor: Settings | null = null;
  let draft: Settings = { name: "", theme: "light", density: "comfortable" };
  let saveErr = "";

  const loadEl = h("div", { testid: "load" });
  const savedEl = h("p", { testid: "saved" });

  const nameInput = input("name", "Display name", "", v => {
    draft.name = v;
    paint();
  });
  const nameCount = h("span", { testid: "name-count" });
  const nameError = h("p", { testid: "name-error" });
  const themeLight = btn("Light", "theme-light", () => {
    draft.theme = "light";
    paint();
  });
  const themeDark = btn("Dark", "theme-dark", () => {
    draft.theme = "dark";
    paint();
  });
  const densityToggle = btn("", "density-toggle", () => {
    draft.density = draft.density === "compact" ? "comfortable" : "compact";
    paint();
  });
  const preview = h("p", { testid: "preview" });
  const saveBtn = btn("Save", "save", () => onSave());
  const saveErrEl = h("p", { testid: "save-error" });
  const form = h(
    "div",
    { testid: "form" },
    h("label", {}, "Display name ", nameInput),
    nameCount,
    nameError,
    h("div", {}, themeLight, themeDark),
    densityToggle,
    preview,
    saveBtn,
    saveErrEl,
  );

  const el = h("section", { testid: "settings-page" }, loadEl, savedEl, form);

  function savedText(): string {
    if (saved === null) return "";
    if (savingFor !== null) return `Saved: ${fmt(savingFor)} (saving…)`;
    return `Saved: ${fmt(saved)}`;
  }

  function paint(): void {
    if (loadState.s === "loading") {
      loadEl.replaceChildren(h("p", {}, "Loading settings…"));
    } else if (loadState.s === "err") {
      loadEl.replaceChildren(
        h("p", {}, `Could not load settings: ${loadState.msg}`),
        btn("Retry", "retry-load", () => load()),
      );
    } else {
      loadEl.replaceChildren();
    }

    savedEl.textContent = savedText();
    form.hidden = loadState.s !== "ok";

    nameCount.textContent = `${draft.name.length}/${NAME_MAX}`;
    nameError.textContent = nameProblem(draft.name);
    themeLight.setAttribute("aria-pressed", String(draft.theme === "light"));
    themeDark.setAttribute("aria-pressed", String(draft.theme === "dark"));
    densityToggle.textContent = `density: ${draft.density}`;
    preview.textContent = `Preview: ${draft.theme} / ${draft.density}`;
    saveErrEl.textContent = saveErr;
  }

  function load(): void {
    const seq = ++loadSeq;
    loadState = { s: "loading" };
    paint();
    attempt(() => loadSettings()).then(
      s => {
        if (!alive || seq !== loadSeq) return;
        saved = s;
        draft = { ...s };
        nameInput.value = s.name;
        loadState = { s: "ok" };
        paint();
      },
      e => {
        if (!alive || seq !== loadSeq) return;
        loadState = { s: "err", msg: errMsg(e) };
        paint();
      },
    );
  }

  function onSave(): void {
    if (loadState.s !== "ok" || nameProblem(draft.name) !== "") return;
    const payload: Settings = { ...draft };
    const seq = ++saveSeq;
    savingFor = payload;
    saveErr = "";
    paint();
    attempt(() => saveSettings(payload)).then(
      res => {
        if (!alive || seq !== saveSeq) return;
        saved = res;
        savingFor = null;
        paint();
      },
      e => {
        if (!alive || seq !== saveSeq) return;
        savingFor = null;
        saveErr = `Save failed: ${errMsg(e)}`;
        paint();
      },
    );
  }

  paint();
  load();

  return {
    el,
    dispose(): void {
      alive = false;
    },
  };
}
