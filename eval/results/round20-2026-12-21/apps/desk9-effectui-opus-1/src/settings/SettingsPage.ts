import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, Settings } from "../Api.ts"

const maxNameLength = 20

export const nameError = (name: string): string | null =>
  name.length === 0
    ? "Display name is required"
    : name.length > maxNameLength
    ? `Display name must be at most ${maxNameLength} characters, not ${name.length}`
    : null

const formatSettings = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`

export const SettingsPageMessage = UiSchema.TaggedEnum({
  SucceededLoadSettings: { settings: Settings },
  FailedLoadSettings: { reason: Schema.String },
  ClickedRetryLoad: {},
  UpdatedName: { name: Schema.String },
  ClickedThemeLight: {},
  ClickedThemeDark: {},
  ClickedDensityToggle: {},
  ClickedSave: {},
  SucceededSaveSettings: { seq: Schema.Number, settings: Settings },
  FailedSaveSettings: { seq: Schema.Number, reason: Schema.String }
})
export type SettingsPageMessage = typeof SettingsPageMessage.Type

const Load = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: {}
})

const Saving = Schema.Struct({ seq: Schema.Number, settings: Settings })

export const SettingsPageModel = Schema.Struct({
  load: Load,
  // The settings as the server last confirmed them.
  saved: Schema.NullOr(Settings),
  // The save in flight that the saved line shows, if any.
  saving: Schema.NullOr(Saving),
  saveSeq: Schema.Number,
  saveError: Schema.NullOr(Schema.String),
  draft: Settings
})
export type SettingsPageModel = typeof SettingsPageModel.Type

// A newer load cuts an older one, so only the last answer lands.
class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  success: SettingsPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () =>
      api.loadSettings().pipe(Effect.match({
        onSuccess: (settings) => SettingsPageMessage.SucceededLoadSettings({ settings }),
        onFailure: ({ message }) => SettingsPageMessage.FailedLoadSettings({ reason: message })
      }))
  }))
}

// Saves reach the server in the order they were made.
class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { seq: Schema.Number, settings: Settings },
  success: SettingsPageMessage,
  mode: "queue"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ seq, settings }) =>
      api.saveSettings(settings).pipe(Effect.match({
        onSuccess: (saved) => SettingsPageMessage.SucceededSaveSettings({ seq, settings: saved }),
        onFailure: ({ message }) => SettingsPageMessage.FailedSaveSettings({ seq, reason: message })
      }))
  }))
}

const testId = "data-testid"

export const SettingsPage = Html.component({
  name: "SettingsPage",
  model: SettingsPageModel,
  message: SettingsPageMessage
}).make({
  init: ($) =>
    $.set({
      load: Load.Loading(),
      saved: null,
      saving: null,
      saveSeq: 0,
      saveError: null,
      draft: { name: "", theme: "light", density: "comfortable" }
    }).run(LoadSettings.make()),
  update: {
    SucceededLoadSettings: ($, { settings }) =>
      $.model.load._tag === "Loaded"
        ? $.model
        : $.evolve({ load: Load.Loaded(), saved: settings, draft: settings }),
    FailedLoadSettings: ($, { reason }) =>
      $.model.load._tag === "Loaded" ? $.model : $.evolve({ load: Load.Failed({ reason }) }),
    ClickedRetryLoad: ($) =>
      $.model.load._tag === "Loaded"
        ? $.model
        : $.evolve({ load: Load.Loading() }).run(LoadSettings.make()),
    UpdatedName: ($, { name }) => $.evolve({ draft: (draft) => ({ ...draft, name }) }),
    ClickedThemeLight: ($) => $.evolve({ draft: (draft) => ({ ...draft, theme: "light" as const }) }),
    ClickedThemeDark: ($) => $.evolve({ draft: (draft) => ({ ...draft, theme: "dark" as const }) }),
    ClickedDensityToggle: ($) =>
      $.evolve({
        draft: (draft) => ({
          ...draft,
          density: draft.density === "comfortable" ? "compact" as const : "comfortable" as const
        })
      }),
    ClickedSave: ($) => {
      const { draft, load, saveSeq } = $.model
      if (load._tag !== "Loaded" || nameError(draft.name) !== null) return $.model
      const seq = saveSeq + 1
      const settings = { ...draft }
      return $.evolve({ saveSeq: seq, saving: { seq, settings }, saveError: null })
        .run(SaveSettings.make({ seq, settings }))
    },
    SucceededSaveSettings: ($, { seq, settings }) =>
      $.evolve({
        saved: settings,
        saving: (saving) => saving !== null && saving.seq === seq ? null : saving
      }),
    FailedSaveSettings: ($, { seq, reason }) =>
      // Only the latest save speaks for what is on screen; an older one that
      // fails was already superseded.
      $.model.saving !== null && $.model.saving.seq === seq
        ? $.evolve({ saving: null, saveError: `Save failed: ${reason}` })
        : $.model
  },
  view: (h, model) => {
    if (model.load._tag !== "Loaded") {
      return h.section.attr(testId, "settings-page").children(
        model.load._tag === "Loading"
          ? h.p.attr(testId, "load").attr("role", "status").children("Loading settings…")
          : h.div.attr(testId, "load").attr("role", "alert").children(
            `Could not load settings: ${model.load.reason}`,
            " ",
            h.button.attr(testId, "retry-load").attr("type", "button")
              .on("click", SettingsPageMessage.ClickedRetryLoad()).children("Retry")
          )
      )
    }
    const { draft } = model
    const error = nameError(draft.name)
    const savedLine = model.saving !== null
      ? `Saved: ${formatSettings(model.saving.settings)} (saving…)`
      : model.saved !== null
      ? `Saved: ${formatSettings(model.saved)}`
      : "Saved:"
    return h.section.attr(testId, "settings-page").children(
      h.p.attr(testId, "saved").attr("role", "status").children(savedLine),
      h.form.attr("novalidate", "").on("submit", SettingsPageMessage.ClickedSave()).children(
        h.label.attr("for", "settings-name").children("Display name"),
        h.input.attrs({ id: "settings-name", type: "text", autocomplete: "nickname" })
          .attr(testId, "name")
          .attr("aria-invalid", error === null ? "false" : "true")
          .value(draft.name)
          .on("input", ({ value }) => SettingsPageMessage.UpdatedName({ name: value })),
        h.span.attr(testId, "name-count").children(`${draft.name.length}/${maxNameLength}`),
        error !== null && h.p.attr(testId, "name-error").attr("role", "alert").children(error),
        h.div.attr("role", "group").attr("aria-label", "Theme").children(
          h.button.attr(testId, "theme-light").attr("type", "button")
            .attr("aria-pressed", draft.theme === "light" ? "true" : "false")
            .on("click", SettingsPageMessage.ClickedThemeLight()).children("Light"),
          h.button.attr(testId, "theme-dark").attr("type", "button")
            .attr("aria-pressed", draft.theme === "dark" ? "true" : "false")
            .on("click", SettingsPageMessage.ClickedThemeDark()).children("Dark")
        ),
        h.button.attr(testId, "density-toggle").attr("type", "button")
          .on("click", SettingsPageMessage.ClickedDensityToggle())
          .children(`Density: ${draft.density}`),
        h.p.attr(testId, "preview").children(`Preview: ${draft.theme} / ${draft.density}`),
        h.button.attr(testId, "save").attr("type", "submit").children("Save"),
        model.saveError !== null && h.p.attr(testId, "save-error").attr("role", "alert").children(model.saveError)
      )
    )
  }
}).pipe(Component.provide(Layer.mergeAll(LoadSettings.layer, SaveSettings.layer).pipe(Layer.provide(Api.layer))))
