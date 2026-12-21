import { Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { attempt } from "./attempt"

const Theme = Schema.Literals(["light", "dark"])
const Density = Schema.Literals(["comfortable", "compact"])
const Settings = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
type Settings = typeof Settings.Type

const LoadStatus = Schema.Literals(["loading", "loaded", "failed"])

const SettingsMessage = UiSchema.TaggedEnum({
  SucceededLoadSettings: { settings: Settings },
  FailedLoadSettings: { reason: Schema.String },
  UpdatedName: { name: Schema.String },
  ClickedTheme: { theme: Theme },
  ClickedDensityToggle: {},
  ClickedSave: {},
  ClickedRetryLoad: {},
  SucceededSaveSettings: { id: Schema.Number, settings: Settings },
  FailedSaveSettings: { id: Schema.Number, reason: Schema.String }
})

const SettingsModel = Schema.Struct({
  loadStatus: LoadStatus,
  loadError: Schema.String,
  /** the last settings the server answered with: what the saved line shows */
  saved: Schema.NullOr(Settings),
  /** the form; belongs to the user once loaded, never changed by a save */
  draft: Schema.NullOr(Settings),
  /** the settings of the save in the air, if any */
  saving: Schema.NullOr(Settings),
  /** the latest save; an answer for an older save is ignored */
  saveId: Schema.Number,
  saveError: Schema.NullOr(Schema.String)
})

/** The message for an invalid display name, or null when the name is valid. */
const nameError = (name: string): string | null => {
  if (name.trim() === "") return "Display name is required"
  if (name.length > 20) return `Display name must be at most 20 characters, not ${name.length}`
  return null
}

class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  success: SettingsMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(() =>
    attempt(() => Api.loadSettings()).pipe(Effect.match({
      onSuccess: (settings) => SettingsMessage.SucceededLoadSettings({ settings }),
      onFailure: (reason) => SettingsMessage.FailedLoadSettings({ reason })
    }))
  ))
}

class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { id: Schema.Number, settings: Settings },
  success: SettingsMessage
}) {
  static readonly layer = this.toLayer(({ id, settings }) =>
    attempt(() => Api.saveSettings(settings)).pipe(Effect.match({
      onSuccess: (saved) => SettingsMessage.SucceededSaveSettings({ id, settings: saved }),
      onFailure: (reason) => SettingsMessage.FailedSaveSettings({ id, reason })
    }))
  )
}

const withDraft = (draft: Settings | null, change: (draft: Settings) => Settings) =>
  draft === null ? null : change(draft)

export const SettingsPage = Html.component({
  name: "SettingsPage",
  model: SettingsModel,
  message: SettingsMessage
}).make({
  init: ($) =>
    $.set({
      loadStatus: "loading",
      loadError: "",
      saved: null,
      draft: null,
      saving: null,
      saveId: 0,
      saveError: null
    }).run(LoadSettings.make()),
  update: {
    SucceededLoadSettings: ($, { settings }) =>
      $.evolve({ loadStatus: "loaded", loadError: "", saved: settings, draft: settings }),
    FailedLoadSettings: ($, { reason }) => $.evolve({ loadStatus: "failed", loadError: reason }),
    ClickedRetryLoad: ($) => $.evolve({ loadStatus: "loading", loadError: "" }).run(LoadSettings.make()),
    UpdatedName: ($, { name }) => {
      const draft = withDraft($.model.draft, (d) => ({ ...d, name }))
      return draft === null ? $.model : $.evolve({ draft })
    },
    ClickedTheme: ($, { theme }) => {
      const draft = withDraft($.model.draft, (d) => ({ ...d, theme }))
      return draft === null ? $.model : $.evolve({ draft })
    },
    ClickedDensityToggle: ($) => {
      const draft = withDraft($.model.draft, (d) => ({
        ...d,
        density: d.density === "compact" ? "comfortable" : "compact"
      }))
      return draft === null ? $.model : $.evolve({ draft })
    },
    ClickedSave: ($) => {
      const draft = $.model.draft
      if (draft === null || nameError(draft.name) !== null) return $.model
      const id = $.model.saveId + 1
      return $.evolve({ saveId: id, saving: draft, saveError: null })
        .run(SaveSettings.make({ id, settings: draft }))
    },
    SucceededSaveSettings: ($, { id, settings }) =>
      id !== $.model.saveId ? $.model : $.evolve({ saved: settings, saving: null }),
    FailedSaveSettings: ($, { id, reason }) =>
      id !== $.model.saveId ? $.model : $.evolve({ saving: null, saveError: `Save failed: ${reason}` })
  },
  view: (h, model) => {
    const draft = model.draft
    const shown = model.saving ?? model.saved
    return h.div(
      model.loadStatus === "loading" && h.p.attr("data-testid", "load").children("Loading settings…"),
      model.loadStatus === "failed" && h.p.attr("data-testid", "load").attr("role", "alert")
        .children(`Could not load settings: ${model.loadError}`),
      model.loadStatus === "failed" && h.button.attr("data-testid", "retry-load")
        .on("click", SettingsMessage.ClickedRetryLoad()).children("Retry"),
      model.loadStatus === "loaded" && shown !== null && h.p.attr("data-testid", "saved").children(
        `Saved: ${shown.name} · ${shown.theme} · ${shown.density}${model.saving !== null ? " (saving…)" : ""}`
      ),
      model.loadStatus === "loaded" && model.saveError !== null &&
        h.p.attr("data-testid", "save-error").attr("role", "alert").children(model.saveError),
      model.loadStatus === "loaded" && draft !== null && h.div(
        h.label.children(
          "Display name ",
          h.input.attr("data-testid", "name").value(draft.name)
            .on("input", ({ value }) => SettingsMessage.UpdatedName({ name: value }))
        ),
        h.p.attr("data-testid", "name-count").children(`${draft.name.length}/20`),
        nameError(draft.name) !== null &&
          h.p.attr("data-testid", "name-error").attr("role", "alert").children(nameError(draft.name)),
        h.div(
          h.button.attr("data-testid", "theme-light").on("click", SettingsMessage.ClickedTheme({ theme: "light" }))
            .children("Light"),
          h.button.attr("data-testid", "theme-dark").on("click", SettingsMessage.ClickedTheme({ theme: "dark" }))
            .children("Dark")
        ),
        h.button.attr("data-testid", "density-toggle").on("click", SettingsMessage.ClickedDensityToggle())
          .children(`Density: ${draft.density}`),
        h.p.attr("data-testid", "preview").children(`Preview: ${draft.theme} / ${draft.density}`),
        h.button.attr("data-testid", "save").on("click", SettingsMessage.ClickedSave()).children("Save")
      )
    )
  }
})

/** The Commands the settings page issues: the App provides them. */
export const settingsCommands = Layer.mergeAll(LoadSettings.layer, SaveSettings.layer)
