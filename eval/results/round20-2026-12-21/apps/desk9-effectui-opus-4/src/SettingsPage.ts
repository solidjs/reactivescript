import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Api, Settings, testId, Theme } from "./domain.ts"

export const SettingsPageMessage = UiSchema.TaggedEnum({
  ClickedRetryLoad: {},
  UpdatedName: { name: Schema.String },
  ClickedTheme: { theme: Theme },
  ClickedDensityToggle: {},
  ClickedSave: {},
  SucceededLoadSettings: { settings: Settings },
  FailedLoadSettings: { message: Schema.String },
  SucceededSaveSettings: { seq: Schema.Number, settings: Settings },
  FailedSaveSettings: { seq: Schema.Number, message: Schema.String }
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
        onFailure: (message) => SettingsPageMessage.FailedLoadSettings({ message })
      }))
  }))
}

class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { seq: Schema.Number, settings: Settings },
  success: SettingsPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const api = yield* Api
    return ({ seq, settings }) =>
      api.saveSettings(settings).pipe(Effect.match({
        onSuccess: (saved) => SettingsPageMessage.SucceededSaveSettings({ seq, settings: saved }),
        onFailure: (message) => SettingsPageMessage.FailedSaveSettings({ seq, message })
      }))
  }))
}

const LoadState = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: {}
})

const maxNameLength = 20

const nameError = (name: string): string | null =>
  name.length === 0
    ? "Display name is required"
    : name.length > maxNameLength
    ? `Display name must be at most ${maxNameLength} characters, not ${name.length}`
    : null

const describe = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`

const SettingsPageDef = Html.component({
  name: "SettingsPage",
  model: Schema.Struct({
    load: LoadState,
    saved: Schema.NullOr(Settings),
    draft: Settings,
    // Saves in the air, oldest first. The newest one is what the saved line shows.
    saving: Schema.Array(Schema.Struct({ seq: Schema.Number, settings: Settings })),
    nextSeq: Schema.Number,
    // The newest save the server has answered, so an older answer can't overwrite a newer one.
    appliedSeq: Schema.Number,
    saveError: Schema.NullOr(Schema.String)
  }),
  message: SettingsPageMessage,
  restore: false
})

export const SettingsPageNoDeps = SettingsPageDef.make({
  init: ($) =>
    $.set({
      load: LoadState.Loading(),
      saved: null,
      draft: { name: "", theme: "light", density: "comfortable" },
      saving: [],
      nextSeq: 0,
      appliedSeq: -1,
      saveError: null
    }).run(LoadSettings.make()),
  update: {
    ClickedRetryLoad: ($) => $.evolve({ load: LoadState.Loading() }).run(LoadSettings.make()),
    SucceededLoadSettings: ($, { settings }) =>
      $.model.load._tag === "Loaded"
        ? $.model
        : $.evolve({ load: LoadState.Loaded(), saved: settings, draft: settings }),
    FailedLoadSettings: ($, { message }) =>
      $.model.load._tag === "Loaded" ? $.model : $.evolve({ load: LoadState.Failed({ message }) }),
    UpdatedName: ($, { name }) => $.evolve({ draft: (draft) => ({ ...draft, name }) }),
    ClickedTheme: ($, { theme }) => $.evolve({ draft: (draft) => ({ ...draft, theme }) }),
    ClickedDensityToggle: ($) =>
      $.evolve({
        draft: (draft) => ({ ...draft, density: draft.density === "compact" ? "comfortable" : "compact" })
      }),
    ClickedSave: ($) => {
      const { draft, load, nextSeq } = $.model
      if (load._tag !== "Loaded" || nameError(draft.name) !== null) return $.model
      return $.evolve({
        saving: (saving) => [...saving, { seq: nextSeq, settings: draft }],
        nextSeq: nextSeq + 1,
        saveError: null
      }).run(SaveSettings.make({ seq: nextSeq, settings: draft }))
    },
    SucceededSaveSettings: ($, { seq, settings }) =>
      $.evolve({
        saving: (saving) => saving.filter((s) => s.seq !== seq),
        saved: (saved) => seq > $.model.appliedSeq ? settings : saved,
        appliedSeq: (applied) => Math.max(applied, seq)
      }),
    FailedSaveSettings: ($, { message, seq }) =>
      $.evolve({
        saving: (saving) => saving.filter((s) => s.seq !== seq),
        saveError: `Save failed: ${message}`
      })
  },
  view: (h, model) => {
    if (model.load._tag !== "Loaded") {
      return h.section.attr("aria-label", "Settings").children(
        model.load._tag === "Loading"
          ? h.p.attrs({ [testId]: "load", role: "status" }).children("Loading settings…")
          : h.div.attr(testId, "load").children(
            h.p.attr("role", "alert").children(`Could not load settings: ${model.load.message}`),
            h.button.attrs({ type: "button", [testId]: "retry-load" })
              .on("click", SettingsPageMessage.ClickedRetryLoad()).children("retry")
          )
      )
    }
    const { draft } = model
    const pending = model.saving[model.saving.length - 1]
    const savedLine = pending !== undefined
      ? `Saved: ${describe(pending.settings)} (saving…)`
      : model.saved !== null
      ? `Saved: ${describe(model.saved)}`
      : ""
    const error = nameError(draft.name)
    const nameErrorId = h.id("name-error")
    return h.section.attr("aria-label", "Settings").children(
      h.p.attrs({ [testId]: "saved", role: "status" }).children(savedLine),
      h.form.on("submit", SettingsPageMessage.ClickedSave()).children(
        h.label(
          "Display name ",
          h.input.attrs({
            [testId]: "name",
            "aria-invalid": error !== null ? "true" : undefined,
            "aria-describedby": error !== null ? nameErrorId : undefined
          }).value(draft.name)
            .on("input", ({ value }) => SettingsPageMessage.UpdatedName({ name: value }))
        ),
        h.span.attr(testId, "name-count").children(`${draft.name.length}/${maxNameLength}`),
        error !== null && h.p.id(nameErrorId).attrs({ [testId]: "name-error", role: "alert" }).children(error),
        h.div.attrs({ role: "group", "aria-label": "Theme" }).children(
          h.button.attrs({ type: "button", [testId]: "theme-light", "aria-pressed": `${draft.theme === "light"}` })
            .on("click", SettingsPageMessage.ClickedTheme({ theme: "light" })).children("light"),
          h.button.attrs({ type: "button", [testId]: "theme-dark", "aria-pressed": `${draft.theme === "dark"}` })
            .on("click", SettingsPageMessage.ClickedTheme({ theme: "dark" })).children("dark")
        ),
        h.button.attrs({ type: "button", [testId]: "density-toggle" })
          .on("click", SettingsPageMessage.ClickedDensityToggle()).children(`density: ${draft.density}`),
        h.p.attr(testId, "preview").children(`Preview: ${draft.theme} / ${draft.density}`),
        h.button.attrs({ type: "submit", [testId]: "save" }).children("save"),
        model.saveError !== null && h.p.attrs({ [testId]: "save-error", role: "alert" }).children(model.saveError)
      )
    )
  }
})

export const SettingsPage = SettingsPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(LoadSettings.layer, SaveSettings.layer))
)
