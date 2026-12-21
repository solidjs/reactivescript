import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, Settings, Theme } from "../Api.ts"

const maxName = 20

export const nameError = (name: string): string | null =>
  name.trim() === ""
    ? "Display name is required"
    : name.length > maxName
    ? `Display name must be at most ${maxName} characters, not ${name.length}`
    : null

const SettingsMessage = UiSchema.TaggedEnum({
  SucceededLoadSettings: { settings: Settings },
  FailedLoadSettings: { reason: Schema.String },
  ClickedRetryLoad: {},
  UpdatedName: { name: Schema.String },
  ClickedTheme: { theme: Theme },
  ClickedDensityToggle: {},
  ClickedSave: {},
  SucceededSaveSettings: { seq: Schema.Number, settings: Settings },
  FailedSaveSettings: { seq: Schema.Number, reason: Schema.String }
})

class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  success: SettingsMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return () =>
      api.loadSettings().pipe(Effect.match({
        onSuccess: (settings) => SettingsMessage.SucceededLoadSettings({ settings }),
        onFailure: ({ reason }) => SettingsMessage.FailedLoadSettings({ reason })
      }))
  }))
}

class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { seq: Schema.Number, settings: Settings },
  success: SettingsMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ seq, settings }) =>
      api.saveSettings(settings).pipe(Effect.match({
        onSuccess: (saved) => SettingsMessage.SucceededSaveSettings({ seq, settings: saved }),
        onFailure: ({ reason }) => SettingsMessage.FailedSaveSettings({ seq, reason })
      }))
  }))
}

const Load = Schema.Union([
  Schema.TaggedStruct("Loading", {}),
  Schema.TaggedStruct("Failed", { reason: Schema.String }),
  Schema.TaggedStruct("Loaded", {})
])

const PendingSave = Schema.Struct({ seq: Schema.Number, settings: Settings })

const defaults: Settings = { name: "", theme: "light", density: "comfortable" }

const SettingsPageNoDeps = Html.component({
  name: "SettingsPage",
  model: Schema.Struct({
    load: Load,
    // What the server last confirmed, and the save it came from.
    saved: Settings,
    savedSeq: Schema.Number,
    // Saves in flight, oldest first. The newest one is what the saved line shows.
    pending: Schema.Array(PendingSave),
    nextSeq: Schema.Number,
    draft: Settings,
    saveError: Schema.NullOr(Schema.String)
  }),
  message: SettingsMessage
}).make({
  init: ($) =>
    $.set({
      load: { _tag: "Loading" },
      saved: defaults,
      savedSeq: -1,
      pending: [],
      nextSeq: 0,
      draft: defaults,
      saveError: null
    }).run(LoadSettings.make()),
  update: {
    SucceededLoadSettings: ($, { settings }) =>
      $.evolve({ load: { _tag: "Loaded" }, saved: settings, draft: settings }),
    FailedLoadSettings: ($, { reason }) => $.evolve({ load: { _tag: "Failed", reason } }),
    ClickedRetryLoad: ($) =>
      $.model.load._tag === "Loaded" ? $.model : $.evolve({ load: { _tag: "Loading" } }).run(LoadSettings.make()),
    UpdatedName: ($, { name }) => $.evolve({ draft: { ...$.model.draft, name } }),
    ClickedTheme: ($, { theme }) => $.evolve({ draft: { ...$.model.draft, theme } }),
    ClickedDensityToggle: ($) =>
      $.evolve({
        draft: {
          ...$.model.draft,
          density: $.model.draft.density === "compact" ? "comfortable" : "compact"
        }
      }),
    ClickedSave: ($) => {
      const m = $.model
      if (m.load._tag !== "Loaded" || nameError(m.draft.name) !== null) return m
      const seq = m.nextSeq
      const settings = m.draft
      return $.evolve({
        pending: [...m.pending, { seq, settings }],
        nextSeq: seq + 1,
        saveError: null
      }).run(SaveSettings.make({ seq, settings }))
    },
    SucceededSaveSettings: ($, { seq, settings }) => {
      const m = $.model
      const pending = m.pending.filter((p) => p.seq !== seq)
      // A save that lands after a newer one has already been confirmed is older news.
      return seq > m.savedSeq
        ? $.evolve({ pending, saved: settings, savedSeq: seq })
        : $.evolve({ pending })
    },
    FailedSaveSettings: ($, { seq, reason }) =>
      $.evolve({ pending: $.model.pending.filter((p) => p.seq !== seq), saveError: reason })
  },
  view: (h, model) => {
    const line = (s: Settings) => `Saved: ${s.name} · ${s.theme} · ${s.density}`
    const latest = model.pending[model.pending.length - 1]
    const error = nameError(model.draft.name)
    return h.section.class("page settings").children(
      h.h2("Settings"),
      model.load._tag === "Loading" &&
        h.p.attr("data-testid", "load").attr("role", "status").children("Loading settings…"),
      model.load._tag === "Failed" &&
        h.div.attr("data-testid", "load").attr("role", "alert").children(
          `Could not load settings: ${model.load.reason}`,
          " ",
          h.button.attr("data-testid", "retry-load").attr("type", "button")
            .on("click", SettingsMessage.ClickedRetryLoad()).children("Retry")
        ),
      model.load._tag === "Loaded" && h.div.children(
        h.p.attr("data-testid", "saved").attr("role", "status").children(
          latest === undefined ? line(model.saved) : `${line(latest.settings)} (saving…)`
        ),
        h.form.on("submit", SettingsMessage.ClickedSave()).children(
          h.label.children(
            "Display name ",
            h.input.attr("data-testid", "name").attr("aria-invalid", error === null ? "false" : "true")
              .value(model.draft.name)
              .on("input", ({ value }) => SettingsMessage.UpdatedName({ name: value }))
          ),
          " ",
          h.span.attr("data-testid", "name-count").children(`${model.draft.name.length}/${maxName}`),
          error !== null && h.p.attr("data-testid", "name-error").attr("role", "alert").children(error),
          h.div.attr("role", "group").attr("aria-label", "Theme").children(
            h.button.attr("data-testid", "theme-light").attr("type", "button")
              .attr("aria-pressed", model.draft.theme === "light" ? "true" : "false")
              .on("click", SettingsMessage.ClickedTheme({ theme: "light" })).children("Light"),
            h.button.attr("data-testid", "theme-dark").attr("type", "button")
              .attr("aria-pressed", model.draft.theme === "dark" ? "true" : "false")
              .on("click", SettingsMessage.ClickedTheme({ theme: "dark" })).children("Dark")
          ),
          h.button.attr("data-testid", "density-toggle").attr("type", "button")
            .on("click", SettingsMessage.ClickedDensityToggle())
            .children(`Density: ${model.draft.density}`),
          h.p.attr("data-testid", "preview").children(`Preview: ${model.draft.theme} / ${model.draft.density}`),
          h.button.attr("data-testid", "save").attr("type", "submit").children("Save"),
          model.saveError !== null &&
            h.p.attr("data-testid", "save-error").attr("role", "alert").children(`Save failed: ${model.saveError}`)
        )
      )
    )
  }
})

export const SettingsPage = SettingsPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(LoadSettings.layer, SaveSettings.layer).pipe(Layer.provide(Api.layer)))
)
