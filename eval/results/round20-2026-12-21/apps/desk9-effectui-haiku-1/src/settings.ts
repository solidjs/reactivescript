import { Effect, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { loadSettings, saveSettings } from "./api.js"
import { attempt } from "./backend.ts"

const Theme = Schema.Literals(["light", "dark"])
const Density = Schema.Literals(["comfortable", "compact"])
const Settings = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
type Settings = typeof Settings.Type

const NAME_MAX = 20

const SettingsMessage = UiSchema.TaggedEnum({
  ClickedRetryLoad: {},
  SucceededLoad: { settings: Settings },
  FailedLoad: { reason: Schema.String },
  UpdatedName: { name: Schema.String },
  PickedTheme: { theme: Theme },
  ToggledDensity: {},
  ClickedSave: {},
  SucceededSave: { settings: Settings },
  FailedSave: { reason: Schema.String }
})

const SettingsModel = Schema.Struct({
  status: Schema.Literals(["loading", "ready", "failed"]),
  loadError: Schema.NullOr(Schema.String),
  saved: Schema.NullOr(Settings),
  savingAs: Schema.NullOr(Settings),
  saveError: Schema.NullOr(Schema.String),
  draft: Settings
})

const nameProblem = (name: string): string | null =>
  name.length === 0
    ? "Display name is required"
    : name.length > NAME_MAX
      ? `Display name must be at most ${NAME_MAX} characters, not ${name.length}`
      : null

const showSettings = (s: Settings) => `${s.name} · ${s.theme} · ${s.density}`

class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  success: SettingsMessage
}) {
  static readonly layer = this.toLayer(() =>
    attempt(() => loadSettings()).pipe(Effect.match({
      onSuccess: (settings) => SettingsMessage.SucceededLoad({ settings }),
      onFailure: (reason) => SettingsMessage.FailedLoad({ reason })
    }))
  )
}

class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { settings: Settings },
  success: SettingsMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ settings }) =>
    attempt(() => saveSettings(settings)).pipe(Effect.match({
      onSuccess: (saved) => SettingsMessage.SucceededSave({ settings: saved }),
      onFailure: (reason) => SettingsMessage.FailedSave({ reason })
    }))
  )
}

export const SettingsPage = Html.component({
  name: "SettingsPage",
  model: SettingsModel,
  message: SettingsMessage
}).make({
  init: ($) => $.set({
    status: "loading",
    loadError: null,
    saved: null,
    savingAs: null,
    saveError: null,
    draft: { name: "", theme: "light", density: "comfortable" }
  }).run(LoadSettings.make()),
  update: {
    ClickedRetryLoad: ($) =>
      $.evolve({ status: "loading", loadError: null }).run(LoadSettings.make()),

    SucceededLoad: ($, { settings }) =>
      $.evolve({ status: "ready", loadError: null, saved: settings, draft: settings }),

    FailedLoad: ($, { reason }) =>
      $.evolve({ status: "failed", loadError: `Could not load settings: ${reason}` }),

    UpdatedName: ($, { name }) => $.evolve({ draft: { ...$.model.draft, name } }),

    PickedTheme: ($, { theme }) => $.evolve({ draft: { ...$.model.draft, theme } }),

    ToggledDensity: ($) =>
      $.evolve({
        draft: {
          ...$.model.draft,
          density: $.model.draft.density === "comfortable" ? "compact" : "comfortable"
        }
      }),

    ClickedSave: ($) => {
      const settings = $.model.draft
      if (nameProblem(settings.name) !== null) return $.model
      return $.evolve({ savingAs: settings, saveError: null })
        .run(SaveSettings.make({ settings }))
    },

    SucceededSave: ($, { settings }) => $.evolve({ saved: settings, savingAs: null }),

    FailedSave: ($, { reason }) =>
      $.evolve({ savingAs: null, saveError: `Save failed: ${reason}` })
  },
  view: (h, model) => {
    const draft = model.draft
    const problem = nameProblem(draft.name)
    const savedLine = model.savingAs !== null
      ? `Saved: ${showSettings(model.savingAs)} (saving…)`
      : model.saved !== null ? `Saved: ${showSettings(model.saved)}` : null

    return h.div.children(
      model.status === "loading" && h.p.attr("data-testid", "load").children("Loading settings…"),
      model.status === "failed" && h.div.children(
        h.p.attr("data-testid", "load").children(model.loadError),
        h.button.attr("data-testid", "retry-load")
          .on("click", SettingsMessage.ClickedRetryLoad())
          .children("Retry")
      ),
      model.status === "ready" && savedLine !== null && h.p.attr("data-testid", "saved").children(savedLine),
      model.status === "ready" && h.div.children(
        h.label.children(
          "Display name",
          h.input.attr("data-testid", "name")
            .value(draft.name)
            .on("input", ({ value }) => SettingsMessage.UpdatedName({ name: value }))
        ),
        h.p.attr("data-testid", "name-count").children(`${draft.name.length}/${NAME_MAX}`),
        problem !== null && h.p.attr("data-testid", "name-error").children(problem),
        h.div.children(
          h.button.attr("data-testid", "theme-light")
            .attr("aria-pressed", draft.theme === "light" ? "true" : "false")
            .on("click", SettingsMessage.PickedTheme({ theme: "light" }))
            .children("Light"),
          h.button.attr("data-testid", "theme-dark")
            .attr("aria-pressed", draft.theme === "dark" ? "true" : "false")
            .on("click", SettingsMessage.PickedTheme({ theme: "dark" }))
            .children("Dark"),
          h.button.attr("data-testid", "density-toggle")
            .on("click", SettingsMessage.ToggledDensity())
            .children("Density")
        ),
        h.p.attr("data-testid", "preview").children(`Preview: ${draft.theme} / ${draft.density}`),
        h.button.attr("data-testid", "save")
          .on("click", SettingsMessage.ClickedSave())
          .children("Save"),
        model.saveError !== null && h.p.attr("data-testid", "save-error").children(model.saveError)
      )
    )
  }
}).pipe(
  Component.provide(LoadSettings.layer),
  Component.provide(SaveSettings.layer)
)
