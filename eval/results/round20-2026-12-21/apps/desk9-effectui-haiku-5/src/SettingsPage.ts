import { Effect, Schema } from "effect"
import { Command, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { call } from "./backend.ts"

const Theme = Schema.Literals(["light", "dark"])
const Density = Schema.Literals(["comfortable", "compact"])
const SettingsData = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
type SettingsData = typeof SettingsData.Type

const NAME_MAX = 20

/** The reason the draft's name is invalid, or null when it is valid. */
const nameProblem = (name: string): string | null => {
  if (name.trim() === "") return "Display name is required"
  if (name.length > NAME_MAX) return `Display name must be at most ${NAME_MAX} characters, not ${name.length}`
  return null
}

const SettingsModel = Schema.Struct({
  load: Schema.Struct({
    status: Schema.Literals(["loading", "failed", "loaded"]),
    error: Schema.NullOr(Schema.String)
  }),
  saved: Schema.NullOr(SettingsData),
  draft: Schema.NullOr(SettingsData),
  saving: Schema.NullOr(SettingsData),
  saveError: Schema.NullOr(Schema.String)
})

const SettingsMessage = UiSchema.TaggedEnum({
  OpenedSettingsPage: {},
  SucceededLoadSettings: { settings: SettingsData },
  FailedLoadSettings: { reason: Schema.String },
  ClickedRetryLoad: {},
  ChangedName: { name: Schema.String },
  ClickedTheme: { theme: Theme },
  ClickedDensityToggle: {},
  ClickedSave: {},
  SucceededSaveSettings: { settings: SettingsData },
  FailedSaveSettings: { reason: Schema.String }
})

class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  success: SettingsMessage
}) {
  static readonly layer = this.toLayer(() =>
    call(() => Api.loadSettings()).pipe(Effect.match({
      onSuccess: (settings) => SettingsMessage.SucceededLoadSettings({ settings }),
      onFailure: (reason) => SettingsMessage.FailedLoadSettings({ reason })
    })))
}

class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { settings: SettingsData },
  success: SettingsMessage
}) {
  static readonly layer = this.toLayer(({ settings }) =>
    call(() => Api.saveSettings(settings)).pipe(Effect.match({
      onSuccess: (saved) => SettingsMessage.SucceededSaveSettings({ settings: saved }),
      onFailure: (reason) => SettingsMessage.FailedSaveSettings({ reason })
    })))
}

/** The layers this page's Commands need. The app provides them. */
export const SettingsLayers = [LoadSettings.layer, SaveSettings.layer] as const

const PageOpened = Mount.make("SettingsPageOpened", {}, () => Effect.void)

export const SettingsPage = Html.component({
  name: "SettingsPage",
  model: SettingsModel,
  message: SettingsMessage
}).make({
  init: () => ({
    load: { status: "loading", error: null },
    saved: null,
    draft: null,
    saving: null,
    saveError: null
  }),
  update: {
    OpenedSettingsPage: ($) => $.run(LoadSettings.make()),

    ClickedRetryLoad: ($) =>
      $.evolve({ load: { status: "loading", error: null } }).run(LoadSettings.make()),

    SucceededLoadSettings: ($, { settings }) =>
      $.evolve({
        load: { status: "loaded", error: null },
        saved: settings,
        draft: settings,
        saving: null,
        saveError: null
      }),

    FailedLoadSettings: ($, { reason }) =>
      $.evolve({ load: { status: "failed", error: reason } }),

    ChangedName: ($, { name }) =>
      $.model.draft === null ? $.model : $.evolve({ draft: { ...$.model.draft, name } }),

    ClickedTheme: ($, { theme }) =>
      $.model.draft === null ? $.model : $.evolve({ draft: { ...$.model.draft, theme } }),

    ClickedDensityToggle: ($) => {
      const draft = $.model.draft
      if (draft === null) return $.model
      const density = draft.density === "compact" ? "comfortable" : "compact"
      return $.evolve({ draft: { ...draft, density } })
    },

    ClickedSave: ($) => {
      const draft = $.model.draft
      if (draft === null || nameProblem(draft.name) !== null) return $.model
      return $.evolve({ saving: draft, saveError: null }).run(SaveSettings.make({ settings: draft }))
    },

    SucceededSaveSettings: ($, { settings }) =>
      $.evolve({ saved: settings, saving: null }),

    FailedSaveSettings: ($, { reason }) =>
      $.evolve({ saving: null, saveError: reason })
  },
  view: (h, model) => {
    const { load, draft } = model
    const shown = model.saving ?? model.saved
    const problem = draft === null ? null : nameProblem(draft.name)

    const loadBody = load.status === "loading"
      ? h.p("Loading settings…")
      : load.status === "failed"
      ? h.div(
        h.p.attr("role", "alert").children(`Could not load settings: ${load.error}`),
        h.button.attr("data-testid", "retry-load")
          .on("click", SettingsMessage.ClickedRetryLoad())
          .children("retry")
      )
      : null

    const formBody = draft === null
      ? null
      : h.div(
        h.p.attr("data-testid", "saved").children(
          shown === null
            ? ""
            : `Saved: ${shown.name} · ${shown.theme} · ${shown.density}${model.saving === null ? "" : " (saving…)"}`
        ),
        h.label("Display name",
          h.input.attr("data-testid", "name")
            .value(draft.name)
            .on("input", ({ value }) => SettingsMessage.ChangedName({ name: value }))
        ),
        h.p.attr("data-testid", "name-count").children(`${draft.name.length}/${NAME_MAX}`),
        problem === null ? null : h.p.attr("data-testid", "name-error").attr("role", "alert").children(problem),
        h.div(
          h.button.attr("data-testid", "theme-light")
            .attr("aria-pressed", draft.theme === "light" ? "true" : "false")
            .on("click", SettingsMessage.ClickedTheme({ theme: "light" }))
            .children("Light"),
          h.button.attr("data-testid", "theme-dark")
            .attr("aria-pressed", draft.theme === "dark" ? "true" : "false")
            .on("click", SettingsMessage.ClickedTheme({ theme: "dark" }))
            .children("Dark"),
          h.button.attr("data-testid", "density-toggle")
            .on("click", SettingsMessage.ClickedDensityToggle())
            .children("Toggle density")
        ),
        h.p.attr("data-testid", "preview").children(`Preview: ${draft.theme} / ${draft.density}`),
        h.button.attr("data-testid", "save")
          .on("click", SettingsMessage.ClickedSave())
          .children("Save"),
        model.saveError === null
          ? null
          : h.p.attr("data-testid", "save-error").attr("role", "alert").children(model.saveError)
      )

    return h.section.attr("data-testid", "settings-page")
      .onMount(PageOpened().pipe(Mount.map(() => SettingsMessage.OpenedSettingsPage())))
      .children(
        h.div.attr("data-testid", "load").children(loadBody),
        formBody
      )
  }
})
