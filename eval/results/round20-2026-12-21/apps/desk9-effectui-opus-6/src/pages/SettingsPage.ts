import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "../api.js"
import { call, Settings } from "../domain/Desk.ts"

export const SettingsPageMessage = UiSchema.TaggedEnum({
  ClickedRetryLoad: {},
  SucceededLoadSettings: { token: Schema.Number, settings: Settings },
  FailedLoadSettings: { token: Schema.Number, message: Schema.String },
  UpdatedName: { name: Schema.String },
  ClickedThemeLight: {},
  ClickedThemeDark: {},
  ClickedDensityToggle: {},
  SubmittedSettings: {},
  SucceededSaveSettings: { seq: Schema.Number, settings: Settings },
  FailedSaveSettings: { seq: Schema.Number, message: Schema.String }
})

class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  args: { token: Schema.Number },
  success: SettingsPageMessage
}) {
  static readonly layer = this.toLayer(({ token }) =>
    call(() => api.loadSettings()).pipe(Effect.match({
      onSuccess: (settings) => SettingsPageMessage.SucceededLoadSettings({ token, settings }),
      onFailure: (message) => SettingsPageMessage.FailedLoadSettings({ token, message })
    }))
  )
}

class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { seq: Schema.Number, settings: Settings },
  success: SettingsPageMessage
}) {
  static readonly layer = this.toLayer(({ seq, settings }) =>
    call(() => api.saveSettings(settings)).pipe(Effect.match({
      onSuccess: (saved) => SettingsPageMessage.SucceededSaveSettings({ seq, settings: saved }),
      onFailure: (message) => SettingsPageMessage.FailedSaveSettings({ seq, message })
    }))
  )
}

const LoadStatus = Schema.Literals(["loading", "loaded", "failed"])

const PendingSave = Schema.Struct({ seq: Schema.Number, settings: Settings })

export const SettingsPageModel = Schema.Struct({
  load: LoadStatus,
  loadToken: Schema.Number,
  loadError: Schema.String,
  /** What the server last confirmed. */
  saved: Schema.NullOr(Settings),
  /** The seq of the save that produced `saved`, so an older answer can't overwrite a newer one. */
  savedSeq: Schema.Number,
  /** Saves in the air, oldest first. */
  pending: Schema.Array(PendingSave),
  saveError: Schema.NullOr(Schema.String),
  draft: Settings,
  seq: Schema.Number
})
export type SettingsPageModel = typeof SettingsPageModel.Type

export const MAX_NAME = 20

export const nameError = (name: string): string | null =>
  name.trim() === ""
    ? "Display name is required"
    : name.length > MAX_NAME
    ? `Display name must be at most ${MAX_NAME} characters, not ${name.length}`
    : null

const show = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`

export const SettingsPageNoDeps = Html.component({
  name: "SettingsPage",
  model: SettingsPageModel,
  message: SettingsPageMessage
}).make({
  init: ($) =>
    $.set({
      load: "loading",
      loadToken: 0,
      loadError: "",
      saved: null,
      savedSeq: -1,
      pending: [],
      saveError: null,
      draft: { name: "", theme: "light", density: "comfortable" },
      seq: 0
    }).run(LoadSettings.make({ token: 0 })),
  update: {
    ClickedRetryLoad: ($) => {
      if ($.model.load === "loading") return $.model
      const token = $.model.loadToken + 1
      return $.evolve({ load: "loading", loadToken: token, loadError: "" }).run(LoadSettings.make({ token }))
    },
    SucceededLoadSettings: ($, { settings, token }) =>
      token !== $.model.loadToken
        ? $.model
        : $.evolve({ load: "loaded", saved: settings, draft: settings }),
    FailedLoadSettings: ($, { message, token }) =>
      token !== $.model.loadToken ? $.model : $.evolve({ load: "failed", loadError: message }),
    UpdatedName: ($, { name }) => $.evolve({ draft: (d) => ({ ...d, name }) }),
    ClickedThemeLight: ($) => $.evolve({ draft: (d) => ({ ...d, theme: "light" as const }) }),
    ClickedThemeDark: ($) => $.evolve({ draft: (d) => ({ ...d, theme: "dark" as const }) }),
    ClickedDensityToggle: ($) =>
      $.evolve({
        draft: (d) => ({ ...d, density: d.density === "compact" ? "comfortable" as const : "compact" as const })
      }),
    SubmittedSettings: ($) => {
      const { draft, load, seq } = $.model
      if (load !== "loaded" || nameError(draft.name) !== null) return $.model
      return $.evolve({
        seq: seq + 1,
        saveError: null,
        pending: (p) => [...p, { seq, settings: draft }]
      }).run(SaveSettings.make({ seq, settings: draft }))
    },
    SucceededSaveSettings: ($, { seq, settings }) => {
      const newer = seq > $.model.savedSeq
      return $.evolve({
        pending: (p) => p.filter((s) => s.seq !== seq),
        saved: (saved) => newer ? settings : saved,
        savedSeq: (n) => newer ? seq : n
      })
    },
    FailedSaveSettings: ($, { message, seq }) =>
      $.evolve({
        pending: (p) => p.filter((s) => s.seq !== seq),
        saveError: message
      })
  },
  view: (h, model) => {
    const busy = model.pending.length > 0
    const draft = model.draft
    const error = nameError(draft.name)
    const latest = model.pending[model.pending.length - 1]
    return h.section.attr("aria-label", "Settings").children(
      h.h2("Settings"),
      model.load === "loading" &&
        h.p.attr("data-testid", "load").attr("role", "status").children("Loading settings…"),
      model.load === "failed" &&
        h.div.attr("data-testid", "load").attr("role", "alert").children(
          h.span(`Could not load settings: ${model.loadError}`),
          " ",
          h.button.attr("type", "button").attr("data-testid", "retry-load")
            .on("click", SettingsPageMessage.ClickedRetryLoad()).children("Retry")
        ),
      model.load === "loaded" && model.saved !== null && h.div(
        h.p.attr("data-testid", "saved").attr("aria-live", "polite").children(
          latest !== undefined ? `Saved: ${show(latest.settings)} (saving…)` : `Saved: ${show(model.saved)}`
        ),
        model.saveError !== null &&
          h.p.attr("data-testid", "save-error").attr("role", "alert").children(`Save failed: ${model.saveError}`),
        h.form.attr("novalidate", "").on("submit", SettingsPageMessage.SubmittedSettings()).children(
          h.label.attr("for", "settings-name").children("Display name"),
          " ",
          h.input.id("settings-name").attr("type", "text").attr("data-testid", "name")
            .attr("aria-invalid", error !== null ? "true" : "false")
            .attr("aria-describedby", "settings-name-count settings-name-error")
            .value(draft.name)
            .on("input", ({ value }) => SettingsPageMessage.UpdatedName({ name: value })),
          " ",
          h.span.id("settings-name-count").attr("data-testid", "name-count").children(
            `${draft.name.length}/${MAX_NAME}`
          ),
          error !== null &&
            h.p.id("settings-name-error").attr("data-testid", "name-error").attr("role", "alert").children(error),
          h.div.attr("role", "group").attr("aria-label", "Theme").children(
            h.button.attr("type", "button").attr("data-testid", "theme-light")
              .attr("aria-pressed", draft.theme === "light" ? "true" : "false")
              .on("click", SettingsPageMessage.ClickedThemeLight()).children("Light"),
            " ",
            h.button.attr("type", "button").attr("data-testid", "theme-dark")
              .attr("aria-pressed", draft.theme === "dark" ? "true" : "false")
              .on("click", SettingsPageMessage.ClickedThemeDark()).children("Dark")
          ),
          h.div(
            h.button.attr("type", "button").attr("data-testid", "density-toggle")
              .on("click", SettingsPageMessage.ClickedDensityToggle())
              .children(`Density: ${draft.density}`)
          ),
          h.p.attr("data-testid", "preview").children(`Preview: ${draft.theme} / ${draft.density}`),
          h.button.attr("type", "submit").attr("data-testid", "save")
            .attr("aria-busy", busy ? "true" : "false").children("Save")
        )
      )
    )
  }
})

export const SettingsPage = SettingsPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(LoadSettings.layer, SaveSettings.layer))
)
