import { Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "./api.js"
import { call } from "./backend.ts"

export const MAX_NAME = 20

const Theme = Schema.Literals(["light", "dark"])
const Density = Schema.Literals(["comfortable", "compact"])
const Settings = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
type Settings = typeof Settings.Type

const LoadState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: {}
})

const PendingSave = Schema.Struct({ opId: Schema.Number, settings: Settings })

const SettingsModel = Schema.Struct({
  load: LoadState,
  loadSeq: Schema.Number,
  /** What the server last confirmed. */
  saved: Schema.NullOr(Settings),
  /** Saves still in flight, oldest first. */
  saves: Schema.Array(PendingSave),
  nextOpId: Schema.Number,
  saveError: Schema.NullOr(Schema.String),
  draft: Settings
})
type SettingsModel = typeof SettingsModel.Type

export const SettingsMessage = UiSchema.TaggedEnum({
  SucceededLoadSettings: { seq: Schema.Number, settings: Settings },
  FailedLoadSettings: { seq: Schema.Number, message: Schema.String },
  ClickedRetryLoad: {},
  UpdatedName: { name: Schema.String },
  ClickedTheme: { theme: Theme },
  ClickedDensityToggle: {},
  ClickedSave: {},
  SucceededSaveSettings: { opId: Schema.Number, settings: Settings },
  FailedSaveSettings: { opId: Schema.Number, message: Schema.String }
})

class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  args: { seq: Schema.Number },
  success: SettingsMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ seq }) =>
    call(() => api.loadSettings()).pipe(Effect.match({
      onSuccess: (settings) => SettingsMessage.SucceededLoadSettings({ seq, settings }),
      onFailure: (message) => SettingsMessage.FailedLoadSettings({ seq, message })
    }))
  )
}

// Saves from the page run one at a time, in order, so the last answer is the
// server's latest state.
class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { opId: Schema.Number, settings: Settings },
  success: SettingsMessage,
  mode: "queue"
}) {
  static readonly layer = this.toLayer(({ opId, settings }) =>
    call(() => api.saveSettings({ ...settings })).pipe(Effect.match({
      onSuccess: (saved) => SettingsMessage.SucceededSaveSettings({ opId, settings: saved }),
      onFailure: (message) => SettingsMessage.FailedSaveSettings({ opId, message })
    }))
  )
}

export const SettingsLayer = Layer.mergeAll(LoadSettings.layer, SaveSettings.layer)

export const nameError = (name: string): string | null =>
  name.trim().length === 0
    ? "Display name is required"
    : name.length > MAX_NAME
    ? `Display name must be at most ${MAX_NAME} characters, not ${name.length}`
    : null

const savedLine = (model: SettingsModel): string | null => {
  const pending = model.saves[model.saves.length - 1]
  if (pending !== undefined) {
    const s = pending.settings
    return `Saved: ${s.name} · ${s.theme} · ${s.density} (saving…)`
  }
  if (model.saved === null) return null
  const s = model.saved
  return `Saved: ${s.name} · ${s.theme} · ${s.density}`
}

export const SettingsPage = Html.component({
  name: "SettingsPage",
  model: SettingsModel,
  message: SettingsMessage
}).make({
  init: ($) =>
    $.set({
      load: LoadState.Loading(),
      loadSeq: 0,
      saved: null,
      saves: [],
      nextOpId: 0,
      saveError: null,
      draft: { name: "", theme: "light", density: "comfortable" }
    }).run(LoadSettings.make({ seq: 0 })),
  update: {
    SucceededLoadSettings: ($, { seq, settings }) =>
      seq !== $.model.loadSeq
        ? $.model
        : $.evolve({ load: LoadState.Loaded(), saved: settings, draft: settings }),
    FailedLoadSettings: ($, { seq, message }) =>
      seq !== $.model.loadSeq ? $.model : $.evolve({ load: LoadState.Failed({ message }) }),
    ClickedRetryLoad: ($) => {
      if ($.model.load._tag === "Loaded") return $.model
      const seq = $.model.loadSeq + 1
      return $.evolve({ load: LoadState.Loading(), loadSeq: seq }).run(LoadSettings.make({ seq }))
    },
    UpdatedName: ($, { name }) => $.evolve({ draft: (d) => ({ ...d, name }) }),
    ClickedTheme: ($, { theme }) => $.evolve({ draft: (d) => ({ ...d, theme }) }),
    ClickedDensityToggle: ($) =>
      $.evolve({
        draft: (d) => ({ ...d, density: d.density === "compact" ? "comfortable" as const : "compact" as const })
      }),
    ClickedSave: ($) => {
      if ($.model.load._tag !== "Loaded" || nameError($.model.draft.name) !== null) return $.model
      const opId = $.model.nextOpId
      const settings = $.model.draft
      return $.evolve({
        saves: (saves) => [...saves, { opId, settings }],
        nextOpId: opId + 1,
        saveError: null
      }).run(SaveSettings.make({ opId, settings }))
    },
    SucceededSaveSettings: ($, { opId, settings }) =>
      $.evolve({ saved: settings, saves: (saves) => saves.filter((s) => s.opId !== opId) }),
    FailedSaveSettings: ($, { opId, message }) =>
      $.evolve({
        saves: (saves) => saves.filter((s) => s.opId !== opId),
        saveError: `Save failed: ${message}`
      })
  },
  view: (h, model) => {
    if (model.load._tag !== "Loaded") {
      return h.section.attr("aria-label", "Settings").children(
        model.load._tag === "Loading"
          ? h.p.attrs({ "data-testid": "load", role: "status" }).children("Loading settings…")
          : h.div(
            h.p.attrs({ "data-testid": "load", role: "alert" }).children(
              `Could not load settings: ${model.load.message}`
            ),
            h.button.attrs({ type: "button", "data-testid": "retry-load" })
              .on("click", SettingsMessage.ClickedRetryLoad())
              .children("retry")
          )
      )
    }
    const draft = model.draft
    const error = nameError(draft.name)
    const line = savedLine(model)
    return h.section.attr("aria-label", "Settings").children(
      line !== null && h.p.attrs({ "data-testid": "saved", role: "status" }).children(line),
      h.form.on("submit", SettingsMessage.ClickedSave()).children(
        h.label.children(
          "Display name ",
          h.input.attrs({
            "data-testid": "name",
            type: "text",
            "aria-invalid": error !== null ? "true" : "false"
          }).value(draft.name)
            .on("input", ({ value }) => SettingsMessage.UpdatedName({ name: value }))
        ),
        " ",
        h.span.attr("data-testid", "name-count").children(`${draft.name.length}/${MAX_NAME}`),
        error !== null && h.p.attrs({ "data-testid": "name-error", role: "alert" }).children(error),
        h.div.attr("role", "group").attr("aria-label", "Theme").children(
          h.button.attrs({
            type: "button",
            "data-testid": "theme-light",
            "aria-pressed": draft.theme === "light" ? "true" : "false"
          }).on("click", SettingsMessage.ClickedTheme({ theme: "light" })).children("light"),
          h.button.attrs({
            type: "button",
            "data-testid": "theme-dark",
            "aria-pressed": draft.theme === "dark" ? "true" : "false"
          }).on("click", SettingsMessage.ClickedTheme({ theme: "dark" })).children("dark")
        ),
        h.button.attrs({ type: "button", "data-testid": "density-toggle" })
          .on("click", SettingsMessage.ClickedDensityToggle())
          .children(`density: ${draft.density}`),
        h.p.attr("data-testid", "preview").children(`Preview: ${draft.theme} / ${draft.density}`),
        h.button.attrs({ type: "submit", "data-testid": "save" }).children("Save")
      ),
      model.saveError !== null &&
        h.p.attrs({ "data-testid": "save-error", role: "alert" }).children(model.saveError)
    )
  }
})
