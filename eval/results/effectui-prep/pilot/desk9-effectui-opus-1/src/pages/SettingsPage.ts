import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { describeSettings, maxNameLength, nameError, nameLength, Settings, Theme } from "../domain/Settings.ts"
import { UserSettings } from "../settings/UserSettings.ts"

const SettingsPageMessage = UiSchema.TaggedEnum({
  SucceededLoadSettings: { settings: Settings },
  FailedLoadSettings: { message: Schema.String },
  ClickedRetryLoad: {},
  UpdatedName: { name: Schema.String },
  ClickedTheme: { theme: Theme },
  ClickedDensityToggle: {},
  ClickedSave: {},
  SucceededSaveSettings: { seq: Schema.Number, settings: Settings },
  FailedSaveSettings: { seq: Schema.Number, message: Schema.String }
})

class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  success: SettingsPageMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const settings = yield* UserSettings
    return () =>
      settings.load.pipe(Effect.match({
        onSuccess: (settings) => SettingsPageMessage.SucceededLoadSettings({ settings }),
        onFailure: ({ message }) => SettingsPageMessage.FailedLoadSettings({ message })
      }))
  }))
}

class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { seq: Schema.Number, settings: Settings },
  success: SettingsPageMessage
}) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const store = yield* UserSettings
    return ({ seq, settings }) =>
      store.save(settings).pipe(Effect.match({
        onSuccess: (settings) => SettingsPageMessage.SucceededSaveSettings({ seq, settings }),
        onFailure: ({ message }) => SettingsPageMessage.FailedSaveSettings({ seq, message })
      }))
  }))
}

const Load = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { message: Schema.String },
  Loaded: {}
})

const PendingSave = Schema.Struct({ seq: Schema.Number, settings: Settings })

const SettingsPageModel = Schema.Struct({
  load: Load,
  // The settings as the server last confirmed them, and which save answered them.
  saved: Schema.NullOr(Settings),
  savedSeq: Schema.Number,
  // Saves still in flight, oldest first.
  saves: Schema.Array(PendingSave),
  nextSeq: Schema.Number,
  draft: Settings,
  saveError: Schema.NullOr(Schema.String)
})

const emptyDraft: Settings = { name: "", theme: "light", density: "comfortable" }

export const SettingsPage = Html.component({
  name: "SettingsPage",
  model: SettingsPageModel,
  message: SettingsPageMessage
}).make({
  init: ($) =>
    $.set({
      load: Load.Loading(),
      saved: null,
      savedSeq: -1,
      saves: [],
      nextSeq: 0,
      draft: emptyDraft,
      saveError: null
    }).run(LoadSettings.make()),
  update: {
    SucceededLoadSettings: ($, { settings }) =>
      $.evolve({ load: Load.Loaded(), saved: settings, draft: settings }),
    FailedLoadSettings: ($, { message }) => $.evolve({ load: Load.Failed({ message }) }),
    ClickedRetryLoad: ($) => $.evolve({ load: Load.Loading() }).run(LoadSettings.make()),
    UpdatedName: ($, { name }) => $.evolve({ draft: (draft) => ({ ...draft, name }) }),
    ClickedTheme: ($, { theme }) => $.evolve({ draft: (draft) => ({ ...draft, theme }) }),
    ClickedDensityToggle: ($) =>
      $.evolve({
        draft: (draft) => ({ ...draft, density: draft.density === "compact" ? "comfortable" : "compact" })
      }),
    ClickedSave: ($) => {
      const { draft, nextSeq } = $.model
      if ($.model.load._tag !== "Loaded" || nameError(draft.name) !== null) return $.model
      return $.evolve({
        saves: (saves) => [...saves, { seq: nextSeq, settings: draft }],
        nextSeq: nextSeq + 1,
        saveError: null
      }).run(SaveSettings.make({ seq: nextSeq, settings: draft }))
    },
    SucceededSaveSettings: ($, { seq, settings }) =>
      $.evolve({
        saves: (saves) => saves.filter((save) => save.seq !== seq),
        // An older save that answers late doesn't undo a newer one.
        ...(seq > $.model.savedSeq ? { saved: settings, savedSeq: seq } : {})
      }),
    FailedSaveSettings: ($, { message, seq }) =>
      $.evolve({
        saves: (saves) => saves.filter((save) => save.seq !== seq),
        // Only the latest save reports its failure: a newer one replaced it.
        saveError: (error) => seq === $.model.nextSeq - 1 ? `Save failed: ${message}` : error
      })
  },
  view: (h, model) => {
    const pending = model.saves.at(-1)
    const draftError = nameError(model.draft.name)
    return h.section.attr("aria-label", "Settings").children(
      h.h2("Settings"),
      Load.match(model.load, {
        Loading: () => h.p.attrs({ "data-testid": "load", role: "status" }).children("Loading settings…"),
        Failed: ({ message }) =>
          h.div.attrs({ "data-testid": "load", role: "alert" }).children(
            `Could not load settings: ${message} `,
            h.button.attrs({ type: "button", "data-testid": "retry-load" })
              .on("click", SettingsPageMessage.ClickedRetryLoad())
              .children("Retry")
          ),
        Loaded: () => null
      }),
      model.load._tag === "Loaded" && h.div(
        h.p.attrs({ "data-testid": "saved", role: "status" }).children(
          pending !== undefined
            ? `Saved: ${describeSettings(pending.settings)} (saving…)`
            : model.saved !== null
            ? `Saved: ${describeSettings(model.saved)}`
            : ""
        ),
        model.saveError !== null &&
          h.p.attrs({ "data-testid": "save-error", role: "alert" }).children(model.saveError),
        h.div(
          h.label.attr("for", "settings-name").children("Display name "),
          h.input
            .attrs({
              id: "settings-name",
              type: "text",
              "data-testid": "name",
              "aria-invalid": draftError === null ? "false" : "true",
              "aria-describedby": "settings-name-count settings-name-error"
            })
            .value(model.draft.name)
            .on("input", ({ value }) => SettingsPageMessage.UpdatedName({ name: value })),
          h.span.attrs({ id: "settings-name-count", "data-testid": "name-count" }).children(
            `${nameLength(model.draft.name)}/${maxNameLength}`
          ),
          draftError !== null &&
            h.p.attrs({ id: "settings-name-error", "data-testid": "name-error", role: "alert" }).children(draftError)
        ),
        h.div.attrs({ role: "group", "aria-label": "Theme" }).children(
          h.button
            .attrs({
              type: "button",
              "data-testid": "theme-light",
              "aria-pressed": model.draft.theme === "light" ? "true" : "false"
            })
            .on("click", SettingsPageMessage.ClickedTheme({ theme: "light" }))
            .children("Light"),
          h.button
            .attrs({
              type: "button",
              "data-testid": "theme-dark",
              "aria-pressed": model.draft.theme === "dark" ? "true" : "false"
            })
            .on("click", SettingsPageMessage.ClickedTheme({ theme: "dark" }))
            .children("Dark")
        ),
        h.button.attrs({ type: "button", "data-testid": "density-toggle" })
          .on("click", SettingsPageMessage.ClickedDensityToggle())
          .children(`Density: ${model.draft.density}`),
        h.p.attr("data-testid", "preview").children(`Preview: ${model.draft.theme} / ${model.draft.density}`),
        h.button.attrs({ type: "button", "data-testid": "save" })
          .on("click", SettingsPageMessage.ClickedSave())
          .children("Save")
      )
    )
  }
}).pipe(
  Component.provide(Layer.mergeAll(LoadSettings.layer, SaveSettings.layer))
)
