import { Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as Api from "./api.js"
import { attempt } from "./shared.js"

const Theme = Schema.Literals(["light", "dark"])
const Density = Schema.Literals(["comfortable", "compact"])
const SettingsValue = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
type SettingsValueT = typeof SettingsValue.Type

const SettingsMessage = UiSchema.TaggedEnum({
  LoadedSettings: { settings: SettingsValue },
  FailedLoadSettings: { reason: Schema.String },
  ClickedRetryLoad: {},
  UpdatedName: { name: Schema.String },
  PickedTheme: { theme: Theme },
  ToggledDensity: {},
  ClickedSave: {},
  SucceededSave: { settings: SettingsValue },
  FailedSave: { reason: Schema.String }
})

const SettingsModel = Schema.Struct({
  status: Schema.Literals(["loading", "ready", "failed"]),
  loadError: Schema.String,
  saved: SettingsValue,
  pending: Schema.NullOr(SettingsValue),
  saveError: Schema.String,
  draftName: Schema.String,
  draftTheme: Theme,
  draftDensity: Density
})
type SettingsModelT = typeof SettingsModel.Type

const placeholder: SettingsValueT = { name: "", theme: "light", density: "comfortable" }

const initialSettings: SettingsModelT = {
  status: "loading",
  loadError: "",
  saved: placeholder,
  pending: null,
  saveError: "",
  draftName: "",
  draftTheme: "light",
  draftDensity: "comfortable"
}

/** The display-name rule, or "" when the name is valid. */
const nameProblem = (name: string): string =>
  name.trim() === ""
    ? "Display name is required"
    : name.length > 20
    ? `Display name must be at most 20 characters, not ${name.length}`
    : ""

class LoadSettings extends Command.Service<LoadSettings>()("settings/LoadSettings", {
  success: SettingsMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.succeed(() =>
    attempt(() => Api.loadSettings()).pipe(Effect.match({
      onSuccess: (settings) => SettingsMessage.LoadedSettings({ settings }),
      onFailure: (reason) => SettingsMessage.FailedLoadSettings({ reason })
    }))
  ))
}

class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: { settings: SettingsValue },
  success: SettingsMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ settings }) =>
    attempt(() => Api.saveSettings({
      name: settings.name,
      theme: settings.theme,
      density: settings.density
    })).pipe(Effect.match({
      onSuccess: (saved) => SettingsMessage.SucceededSave({ settings: saved }),
      onFailure: (reason) => SettingsMessage.FailedSave({ reason })
    }))
  ))
}

export const SettingsLayers = Layer.mergeAll(LoadSettings.layer, SaveSettings.layer)

export const SettingsPage = Html.component({
  name: "SettingsPage",
  model: SettingsModel,
  message: SettingsMessage
}).make({
  init: ($) => $.set(initialSettings).run(LoadSettings.make()),
  update: {
    LoadedSettings: ($, { settings }) =>
      $.evolve({
        status: "ready",
        loadError: "",
        saved: settings,
        draftName: settings.name,
        draftTheme: settings.theme,
        draftDensity: settings.density
      }),

    FailedLoadSettings: ($, { reason }) => $.evolve({ status: "failed", loadError: reason }),

    ClickedRetryLoad: ($) =>
      $.evolve({ status: "loading", loadError: "" }).run(LoadSettings.make()),

    UpdatedName: ($, { name }) => $.evolve({ draftName: name }),

    PickedTheme: ($, { theme }) => $.evolve({ draftTheme: theme }),

    ToggledDensity: ($) =>
      $.evolve({ draftDensity: (density) => (density === "compact" ? "comfortable" : "compact") }),

    ClickedSave: ($) => {
      if (nameProblem($.model.draftName) !== "") return $.model
      const settings: SettingsValueT = {
        name: $.model.draftName,
        theme: $.model.draftTheme,
        density: $.model.draftDensity
      }
      return $.evolve({ pending: settings, saveError: "" })
        .run(SaveSettings.make({ settings }))
    },

    SucceededSave: ($, { settings }) => $.evolve({ saved: settings, pending: null }),

    FailedSave: ($, { reason }) => $.evolve({ pending: null, saveError: reason })
  },
  view: (h, m) => {
    const problem = nameProblem(m.draftName)
    const savedLine = m.status !== "ready"
      ? ""
      : m.pending === null
      ? `Saved: ${m.saved.name} · ${m.saved.theme} · ${m.saved.density}`
      : `Saved: ${m.pending.name} · ${m.pending.theme} · ${m.pending.density} (saving…)`

    return h.div.children(
      h.div.attr("data-testid", "load").children(
        m.status === "loading" && h.p("Loading settings…"),
        m.status === "failed" && h.div.children(
          h.p(`Could not load settings: ${m.loadError}`),
          h.button.attr("data-testid", "retry-load").on("click", SettingsMessage.ClickedRetryLoad()).children("Retry")
        )
      ),
      h.p.attr("data-testid", "saved").children(savedLine),
      m.status === "ready" && h.div.children(
        h.label.children(
          "Display name",
          h.input.attr("data-testid", "name").value(m.draftName)
            .on("input", ({ value }) => SettingsMessage.UpdatedName({ name: value }))
        ),
        h.span.attr("data-testid", "name-count").children(`${m.draftName.length}/20`),
        h.p.attr("data-testid", "name-error").attr("role", "alert").children(problem),
        h.div.children(
          h.button.attr("data-testid", "theme-light").on("click", SettingsMessage.PickedTheme({ theme: "light" })).children("Light"),
          h.button.attr("data-testid", "theme-dark").on("click", SettingsMessage.PickedTheme({ theme: "dark" })).children("Dark"),
          h.button.attr("data-testid", "density-toggle").on("click", SettingsMessage.ToggledDensity()).children("Toggle density")
        ),
        h.p.attr("data-testid", "preview").children(`Preview: ${m.draftTheme} / ${m.draftDensity}`),
        h.button.attr("data-testid", "save").on("click", SettingsMessage.ClickedSave()).children("Save"),
        h.p.attr("data-testid", "save-error").attr("role", "alert")
          .children(m.saveError === "" ? "" : `Save failed: ${m.saveError}`)
      )
    )
  }
})
