import { Effect, Layer, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Backend, call, promised } from "../backend/Backend.ts"

const Theme = Schema.Literals(["light", "dark"])
const Density = Schema.Literals(["comfortable", "compact"])
const Settings = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
const Load = Schema.Literals(["loading", "loaded", "failed"])
type Settings = typeof Settings.Type

const SettingsModel = Schema.Struct({
  load: Load,
  loadError: Schema.String,
  loadAttempt: Schema.Number,
  // The settings the server last answered with. Until a load answers, the
  // placeholder is never shown.
  saved: Settings,
  draft: Settings,
  saving: Schema.NullOr(Schema.Struct({ token: Schema.Number, settings: Settings })),
  saveError: Schema.NullOr(Schema.String),
  seq: Schema.Number
})

const SettingsMessage = UiSchema.TaggedEnum({
  UpdatedName: { name: Schema.String },
  ClickedTheme: { theme: Theme },
  ClickedDensityToggle: {},
  ClickedSave: {},
  LoadedSettings: { attempt: Schema.Number, settings: Settings },
  FailedLoad: { attempt: Schema.Number, reason: Schema.String },
  ClickedRetryLoad: {},
  SavedSettings: { token: Schema.Number, settings: Settings },
  FailedSave: { token: Schema.Number, reason: Schema.String }
})

class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { token: Schema.Number, settings: Settings },
  success: SettingsMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Backend
    return ({ token, settings }) =>
      promised(() => api.saveSettings(settings)).pipe(Effect.match({
        onSuccess: (saved) => SettingsMessage.SavedSettings({ token, settings: saved }),
        onFailure: (reason) => SettingsMessage.FailedSave({ token, reason })
      }))
  }))
}

/** A name is valid when it has 1 to 20 characters. */
const nameError = (name: string) =>
  name.length === 0
    ? "Display name is required"
    : name.length > 20
    ? `Display name must be at most 20 characters, not ${name.length}`
    : null

const savedLine = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`

const loadSettings = (attempt: number) =>
  Stream.fromEffect(call((api) => api.loadSettings()).pipe(Effect.match({
    onSuccess: (settings) => SettingsMessage.LoadedSettings({ attempt, settings }),
    onFailure: (reason) => SettingsMessage.FailedLoad({ attempt, reason })
  })))

export const SettingsPage = Html.component({
  name: "SettingsPage",
  model: SettingsModel,
  message: SettingsMessage
}).make({
  init: () => {
    const placeholder = { name: "", theme: "light" as const, density: "comfortable" as const }
    return {
      load: "loading",
      loadError: "",
      loadAttempt: 0,
      saved: placeholder,
      draft: placeholder,
      saving: null,
      saveError: null,
      seq: 0
    }
  },
  subscriptions: ({ model }) => {
    const attempt = model.loadAttempt
    return [Subscription.make("load", `${attempt}`, () => loadSettings(attempt))]
  },
  update: {
    UpdatedName: ($, { name }) => $.evolve({ draft: { ...$.model.draft, name } }),

    ClickedTheme: ($, { theme }) => $.evolve({ draft: { ...$.model.draft, theme } }),

    ClickedDensityToggle: ($) =>
      $.evolve({
        draft: { ...$.model.draft, density: $.model.draft.density === "compact" ? "comfortable" : "compact" }
      }),

    ClickedSave: ($) => {
      const draft = $.model.draft
      if (nameError(draft.name) !== null) return $.evolve({})
      const token = $.model.seq + 1
      const settings = { name: draft.name, theme: draft.theme, density: draft.density }
      return $.evolve({ seq: token, saveError: null, saving: { token, settings } }).run(
        SaveSettings.make({ token, settings })
      )
    },

    LoadedSettings: ($, { attempt, settings }) =>
      attempt !== $.model.loadAttempt
        ? $.evolve({})
        : $.evolve({ load: "loaded", saved: settings, draft: settings }),

    FailedLoad: ($, { attempt, reason }) =>
      attempt !== $.model.loadAttempt
        ? $.evolve({})
        : $.evolve({ load: "failed", loadError: reason }),

    ClickedRetryLoad: ($) =>
      $.evolve({ load: "loading", loadError: "", loadAttempt: (n) => n + 1 }),

    SavedSettings: ($, { token, settings }) =>
      token !== $.model.seq ? $.evolve({}) : $.evolve({ saved: settings, saving: null }),

    FailedSave: ($, { token, reason }) =>
      token !== $.model.seq
        ? $.evolve({})
        : $.evolve({ saving: null, saveError: `Save failed: ${reason}` })
  },
  view: (h, model) => {
    const error = nameError(model.draft.name)
    const saved = model.saving === null
      ? savedLine(model.saved)
      : `${savedLine(model.saving.settings)} (saving…)`

    return h.div.children(
      model.load !== "loaded" && h.div.attr("data-testid", "load").children(
        h.p.attr("role", model.load === "failed" ? "alert" : "status").children(
          model.load === "failed" ? `Could not load settings: ${model.loadError}` : "Loading settings…"
        ),
        model.load === "failed" &&
          h.button.attr("data-testid", "retry-load").on("click", SettingsMessage.ClickedRetryLoad()).children("Retry")
      ),
      model.load === "loaded" && h.p.attr("data-testid", "saved").attr("role", "status").children(saved),
      model.load === "loaded" && h.div.children(
        h.label.children(
          "Display name ",
          h.input.attr("data-testid", "name")
            .value(model.draft.name)
            .on("input", ({ value }) => SettingsMessage.UpdatedName({ name: value }))
        ),
        h.span.attr("data-testid", "name-count").children(`${model.draft.name.length}/20`),
        error !== null && h.p.attr("data-testid", "name-error").attr("role", "alert").children(error),
        h.div.children(
          h.button.attr("data-testid", "theme-light")
            .attr("aria-pressed", model.draft.theme === "light" ? "true" : "false")
            .on("click", SettingsMessage.ClickedTheme({ theme: "light" }))
            .children("Light"),
          h.button.attr("data-testid", "theme-dark")
            .attr("aria-pressed", model.draft.theme === "dark" ? "true" : "false")
            .on("click", SettingsMessage.ClickedTheme({ theme: "dark" }))
            .children("Dark")
        ),
        h.button.attr("data-testid", "density-toggle")
          .on("click", SettingsMessage.ClickedDensityToggle())
          .children(`Density: ${model.draft.density}`),
        h.p.attr("data-testid", "preview").children(`Preview: ${model.draft.theme} / ${model.draft.density}`),
        h.button.attr("data-testid", "save").on("click", SettingsMessage.ClickedSave()).children("Save"),
        model.saveError !== null && h.p.attr("data-testid", "save-error").attr("role", "alert").children(model.saveError)
      )
    )
  }
}).pipe(Component.provide(Layer.mergeAll(SaveSettings.layer).pipe(Layer.provideMerge(Backend.layer))))
