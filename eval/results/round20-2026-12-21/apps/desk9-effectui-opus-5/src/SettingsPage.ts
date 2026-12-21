// The settings page: loads the user's settings, edits a draft of them and
// saves it, showing the save at once and rolling back when it fails.
import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, charCount, Settings } from "./Api.ts"

const maxNameLength = 20

export const SettingsPageMessage = UiSchema.TaggedEnum({
  SucceededLoadSettings: { settings: Settings },
  FailedLoadSettings: { reason: Schema.String },
  ClickedRetryLoad: {},
  UpdatedName: { name: Schema.String },
  ClickedThemeLight: {},
  ClickedThemeDark: {},
  ClickedDensityToggle: {},
  ClickedSave: {},
  SucceededSaveSettings: { saveId: Schema.Number, settings: Settings },
  FailedSaveSettings: { saveId: Schema.Number, reason: Schema.String }
})

class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  success: SettingsPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () =>
      api.loadSettings().pipe(Effect.match({
        onSuccess: (settings) => SettingsPageMessage.SucceededLoadSettings({ settings }),
        onFailure: ({ reason }) => SettingsPageMessage.FailedLoadSettings({ reason })
      }))
  }))
}

class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { saveId: Schema.Number, settings: Settings },
  success: SettingsPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ saveId, settings }) =>
      api.saveSettings(settings).pipe(Effect.match({
        onSuccess: (saved) => SettingsPageMessage.SucceededSaveSettings({ saveId, settings: saved }),
        onFailure: ({ reason }) => SettingsPageMessage.FailedSaveSettings({ saveId, reason })
      }))
  }))
}

const Load = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { reason: Schema.String },
  Loaded: {}
})

const PendingSave = Schema.Struct({ saveId: Schema.Number, settings: Settings })

const SettingsPageModel = Schema.Struct({
  load: Load,
  // What the server last confirmed; `null` until the settings load.
  saved: Schema.NullOr(Settings),
  // The id of the save `saved` came from, so an older answer never
  // overwrites a newer one.
  savedId: Schema.Number,
  draft: Settings,
  pending: Schema.Array(PendingSave),
  nextSaveId: Schema.Number,
  saveError: Schema.NullOr(Schema.String)
})
type SettingsPageModel = typeof SettingsPageModel.Type

export const nameError = (name: string): string | null => {
  const length = charCount(name)
  if (name.trim() === "") return "Display name is required"
  if (length > maxNameLength) return `Display name must be at most ${maxNameLength} characters, not ${length}`
  return null
}

const savedLine = (model: SettingsPageModel): string | null => {
  const latest = model.pending.reduce<typeof PendingSave.Type | null>(
    (acc, save) => (acc === null || save.saveId > acc.saveId ? save : acc),
    null
  )
  if (latest !== null && latest.saveId > model.savedId) {
    const s = latest.settings
    return `Saved: ${s.name} · ${s.theme} · ${s.density} (saving…)`
  }
  if (model.saved === null) return null
  const s = model.saved
  return `Saved: ${s.name} · ${s.theme} · ${s.density}`
}

const SettingsPageNoDeps = Html.component({
  name: "SettingsPage",
  model: SettingsPageModel,
  message: SettingsPageMessage
}).make({
  init: ($) =>
    $.set({
      load: Load.Loading(),
      saved: null,
      savedId: -1,
      draft: { name: "", theme: "light", density: "comfortable" },
      pending: [],
      nextSaveId: 0,
      saveError: null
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
    UpdatedName: ($, { name }) => $.evolve({ draft: (d) => ({ ...d, name }) }),
    ClickedThemeLight: ($) => $.evolve({ draft: (d) => ({ ...d, theme: "light" as const }) }),
    ClickedThemeDark: ($) => $.evolve({ draft: (d) => ({ ...d, theme: "dark" as const }) }),
    ClickedDensityToggle: ($) =>
      $.evolve({
        draft: (d) => ({ ...d, density: d.density === "compact" ? "comfortable" as const : "compact" as const })
      }),
    ClickedSave: ($) => {
      if ($.model.load._tag !== "Loaded" || nameError($.model.draft.name) !== null) return $.model
      const saveId = $.model.nextSaveId
      const settings = $.model.draft
      return $.evolve({
        pending: (p) => [...p, { saveId, settings }],
        nextSaveId: saveId + 1,
        saveError: null
      }).run(SaveSettings.make({ saveId, settings }))
    },
    SucceededSaveSettings: ($, { saveId, settings }) =>
      $.evolve({
        pending: (p) => p.filter((s) => s.saveId !== saveId),
        saved: (saved) => (saveId > $.model.savedId ? settings : saved),
        savedId: (id) => Math.max(id, saveId)
      }),
    FailedSaveSettings: ($, { saveId, reason }) =>
      $.evolve({
        pending: (p) => p.filter((s) => s.saveId !== saveId),
        // Only the latest save reports its failure: a newer save has
        // already replaced what this one tried to write.
        saveError: (error) => (saveId === $.model.nextSaveId - 1 ? `Save failed: ${reason}` : error)
      })
  },
  view: (h, model) => {
    const loaded = model.load._tag === "Loaded"
    const line = savedLine(model)
    const error = nameError(model.draft.name)
    return h.section.class("page settings-page").attr("aria-label", "Settings").children(
      h.h2("Settings"),
      model.load._tag === "Loading" &&
        h.p.attr("data-testid", "load").attr("role", "status").children("Loading settings…"),
      model.load._tag === "Failed" &&
        h.div.attr("data-testid", "load").attr("role", "alert").children(
          `Could not load settings: ${model.load.reason}`,
          " ",
          h.button.attr("type", "button").attr("data-testid", "retry-load")
            .on("click", SettingsPageMessage.ClickedRetryLoad()).children("Retry")
        ),
      loaded && line !== null && h.p.attr("data-testid", "saved").attr("aria-live", "polite").children(line),
      loaded &&
        h.form.attr("aria-label", "Your settings").on("submit", SettingsPageMessage.ClickedSave()).children(
          h.label.attr("for", "settings-name").children("Display name"),
          h.input.id("settings-name").attr("data-testid", "name").attr("type", "text")
            .attr("aria-invalid", error === null ? "false" : "true")
            .value(model.draft.name)
            .on("input", ({ value }) => SettingsPageMessage.UpdatedName({ name: value })),
          h.span.attr("data-testid", "name-count").children(`${charCount(model.draft.name)}/${maxNameLength}`),
          error !== null && h.p.attr("data-testid", "name-error").attr("role", "alert").children(error),
          h.div.attr("role", "group").attr("aria-label", "Theme").children(
            h.button.attr("type", "button").attr("data-testid", "theme-light")
              .attr("aria-pressed", model.draft.theme === "light" ? "true" : "false")
              .on("click", SettingsPageMessage.ClickedThemeLight()).children("Light"),
            h.button.attr("type", "button").attr("data-testid", "theme-dark")
              .attr("aria-pressed", model.draft.theme === "dark" ? "true" : "false")
              .on("click", SettingsPageMessage.ClickedThemeDark()).children("Dark")
          ),
          h.button.attr("type", "button").attr("data-testid", "density-toggle")
            .on("click", SettingsPageMessage.ClickedDensityToggle())
            .children(`Density: ${model.draft.density}`),
          h.p.attr("data-testid", "preview").children(`Preview: ${model.draft.theme} / ${model.draft.density}`),
          h.button.attr("type", "submit").attr("data-testid", "save").children("Save"),
          model.saveError !== null &&
            h.p.attr("data-testid", "save-error").attr("role", "alert").children(model.saveError)
        )
    )
  }
})

export const SettingsPage = SettingsPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(LoadSettings.layer, SaveSettings.layer).pipe(Layer.provide(Api.layer)))
)
