import { Backend } from "../backend.js"
import * as api from "../api.js"
import { Effect, Layer, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

const Theme = Schema.Literals(["light", "dark"])
const Density = Schema.Literals(["comfortable", "compact"])
const Settings = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
type Settings = typeof Settings.Type

const SettingsModel = Schema.Struct({
  load: Schema.Literals(["loading", "loaded", "failed"]),
  loadError: Schema.NullOr(Schema.String),
  saved: Schema.NullOr(Settings),
  draft: Schema.NullOr(Settings),
  saving: Schema.NullOr(Settings),
  saveError: Schema.NullOr(Schema.String)
})

const SettingsMessage = UiSchema.TaggedEnum({
  Started: {},
  LoadedSettings: { settings: Settings },
  FailedLoadSettings: { reason: Schema.String },
  ClickedRetryLoad: {},
  UpdatedName: { name: Schema.String },
  ClickedTheme: { theme: Theme },
  ClickedDensityToggle: {},
  ClickedSave: {},
  SavedSettings: { settings: Settings },
  FailedSave: { reason: Schema.String }
})

const NAME_MAX = 20

// Why the draft's name can't be saved, or null when it can.
const nameError = (name: string): string | null => {
  if (name.trim() === "") return "Display name is required"
  if (name.length > NAME_MAX) return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`
  return null
}

const savedText = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`

class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  success: SettingsMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return () =>
      backend.call(() => api.loadSettings()).pipe(Effect.match({
        onSuccess: (settings) => SettingsMessage.LoadedSettings({ settings }),
        onFailure: (reason) => SettingsMessage.FailedLoadSettings({ reason })
      }))
  }))
}

// Latest-wins: a save overtaken by a newer save delivers nothing.
class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { settings: Settings },
  success: SettingsMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const backend = yield* Backend
    return ({ settings }) =>
      backend.call(() => api.saveSettings(settings)).pipe(Effect.match({
        onSuccess: (saved) => SettingsMessage.SavedSettings({ settings: saved }),
        onFailure: (reason) => SettingsMessage.FailedSave({ reason })
      }))
  }))
}

export const SettingsPage = Html.component({
  name: "SettingsPage",
  model: SettingsModel,
  message: SettingsMessage
}).make({
  init: () => ({ load: "loading", loadError: null, saved: null, draft: null, saving: null, saveError: null }),
  subscriptions: () => [
    // Started once per mount, so each visit to the page loads the settings.
    Subscription.make("started", Stream.make(SettingsMessage.Started()))
  ],
  update: {
    Started: ($) => $.run(LoadSettings.make()),
    LoadedSettings: ($, { settings }) =>
      $.evolve({ load: "loaded", loadError: null, saved: settings, draft: settings, saving: null, saveError: null }),
    FailedLoadSettings: ($, { reason }) => $.evolve({ load: "failed", loadError: reason }),
    ClickedRetryLoad: ($) => $.evolve({ load: "loading", loadError: null }).run(LoadSettings.make()),
    UpdatedName: ($, { name }) => {
      const draft = $.model.draft
      return draft === null ? $.model : $.evolve({ draft: { ...draft, name } })
    },
    ClickedTheme: ($, { theme }) => {
      const draft = $.model.draft
      return draft === null ? $.model : $.evolve({ draft: { ...draft, theme } })
    },
    ClickedDensityToggle: ($) => {
      const draft = $.model.draft
      if (draft === null) return $.model
      const density = draft.density === "compact" ? "comfortable" : "compact"
      return $.evolve({ draft: { ...draft, density } })
    },
    ClickedSave: ($) => {
      const draft = $.model.draft
      if (draft === null || nameError(draft.name) !== null) return $.model
      return $.evolve({ saving: draft, saveError: null }).run(SaveSettings.make({ settings: draft }))
    },
    SavedSettings: ($, { settings }) => $.evolve({ saved: settings, saving: null, saveError: null }),
    FailedSave: ($, { reason }) => $.evolve({ saving: null, saveError: reason })
  },
  view: (h, m) => {
    const draft = m.draft
    const error = draft === null ? null : nameError(draft.name)
    return h.section.children(
      h.div.attr("data-testid", "load").attr("role", "status").children(
        m.load === "loading" && "Loading settings…",
        m.load === "failed" && `Could not load settings: ${m.loadError}`,
        m.load === "failed" && h.button.attr("type", "button").attr("data-testid", "retry-load")
          .on("click", SettingsMessage.ClickedRetryLoad()).children("retry")
      ),
      m.saved !== null && h.p.attr("data-testid", "saved").attr("role", "status").children(
        m.saving === null ? savedText(m.saved) : `${savedText(m.saving)} (saving…)`
      ),
      m.saveError !== null && h.p.attr("data-testid", "save-error").attr("role", "alert").children(`Save failed: ${m.saveError}`),
      draft !== null && h.div.children(
        h.label.children(
          "Display name ",
          h.input.attr("type", "text").attr("data-testid", "name").value(draft.name)
            .on("input", ({ value }) => SettingsMessage.UpdatedName({ name: value }))
        ),
        h.span.attr("data-testid", "name-count").children(`${draft.name.length}/${NAME_MAX}`),
        error !== null && h.p.attr("data-testid", "name-error").attr("role", "alert").children(error),
        h.div.children(
          h.button.attr("type", "button").attr("data-testid", "theme-light")
            .attr("aria-pressed", (draft.theme === "light") ? "true" : "false")
            .on("click", SettingsMessage.ClickedTheme({ theme: "light" })).children("Light"),
          h.button.attr("type", "button").attr("data-testid", "theme-dark")
            .attr("aria-pressed", (draft.theme === "dark") ? "true" : "false")
            .on("click", SettingsMessage.ClickedTheme({ theme: "dark" })).children("Dark")
        ),
        h.button.attr("type", "button").attr("data-testid", "density-toggle")
          .on("click", SettingsMessage.ClickedDensityToggle()).children(`Density: ${draft.density}`),
        h.p.attr("data-testid", "preview").children(`Preview: ${draft.theme} / ${draft.density}`),
        h.button.attr("type", "button").attr("data-testid", "save")
          .on("click", SettingsMessage.ClickedSave()).children("Save")
      )
    )
  }
}).pipe(Component.provide(Layer.mergeAll(LoadSettings.layer, SaveSettings.layer)))
