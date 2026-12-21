import { Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as api from "./api.js"
import { call, Density, GetSettings, Settings, Theme } from "./server.ts"
import { shown } from "./shown.ts"

const Msg = UiSchema.TaggedEnum({
  Loaded: { settings: Settings },
  ClickedRetryLoad: {},
  UpdatedName: { value: Schema.String },
  ClickedTheme: { theme: Theme },
  ClickedDensity: {},
  ClickedSave: {},
  Saved: {},
  FailedSave: { reason: Schema.String }
})

// The saved line shows a save from the click; its answer is the settings as saved.
class SaveSettings extends Command.Service<SaveSettings>()("settings/SaveSettings", {
  args: Settings,
  success: Settings,
  error: Schema.String,
  optimistic: (draft) => [GetSettings.patch({}, () => draft)],
  writes: (saved) => [GetSettings.set({}, saved)]
}) {
  static readonly layer = this.toLayer((draft) => call(() => api.saveSettings(draft)))
}

class RetryLoad extends Command.Service<RetryLoad>()("settings/RetryLoad", { invalidates: () => [GetSettings] }) {
  static readonly layer = this.toLayer(() => Effect.void)
}

const nameError = (name: string) =>
  name.length === 0 ? "Display name is required"
    : name.length > 20 ? `Display name must be at most 20 characters, not ${name.length}`
    : ""

const SettingsPageNoDeps = Html.component({
  name: "SettingsPage",
  // the draft is filled once from the loaded settings; after that it is the user's
  model: Schema.Struct({ draft: Schema.NullOr(Settings), saveError: Schema.String }),
  message: Msg,
  queries: {
    settings: {
      query: GetSettings,
      args: () => ({}),
      onChange: (r) => (AsyncResult.isSuccess(r) ? Msg.Loaded({ settings: r.value }) : undefined)
    }
  }
}).make({
  init: () => ({ draft: null, saveError: "" }),
  update: {
    Loaded: ($, { settings }) => ($.model.draft === null ? $.evolve({ draft: settings }) : $.model),
    ClickedRetryLoad: ($) => $.run(RetryLoad.make()),
    UpdatedName: ($, { value }) => ($.model.draft === null ? $.model : $.evolve({ draft: { ...$.model.draft, name: value } })),
    ClickedTheme: ($, { theme }) => ($.model.draft === null ? $.model : $.evolve({ draft: { ...$.model.draft, theme } })),
    ClickedDensity: ($) => {
      const d = $.model.draft
      return d === null ? $.model : $.evolve({ draft: { ...d, density: d.density === "compact" ? "comfortable" as const : "compact" as const } })
    },
    ClickedSave: ($) => {
      const d = $.model.draft
      return d === null || nameError(d.name) !== "" ? $.model
        : $.evolve({ saveError: "" }).run(SaveSettings.make(d).pipe(Command.match({
          onSuccess: () => Msg.Saved(),
          onFailure: (reason: string) => Msg.FailedSave({ reason })
        })))
    },
    Saved: ($) => $.model,
    FailedSave: ($, { reason }) => $.evolve({ saveError: reason })
  },
  view: (h, model) => {
    const s = shown(h.queries.settings)
    if (s === "loading") return h.p.attr("data-testid", "load").children("Loading settings…")
    if ("error" in s) {
      return h.section(
        h.p.attr("data-testid", "load").children(`Could not load settings: ${s.error}`),
        h.button.attr("data-testid", "retry-load").on("click", Msg.ClickedRetryLoad()).children("Retry")
      )
    }
    const saved = s.value, d = model.draft
    const error = d === null ? "" : nameError(d.name)
    return h.main(
      h.p.attr("data-testid", "saved").children(
        `Saved: ${saved.name} · ${saved.theme} · ${saved.density}${h.isRunning(SaveSettings) ? " (saving…)" : ""}`
      ),
      model.saveError !== "" && h.p.attr("data-testid", "save-error").children(`Save failed: ${model.saveError}`),
      d !== null && h.div(
        h.label("Display name ", h.input.attr("data-testid", "name").value(d.name).on("input", ({ value }) => Msg.UpdatedName({ value }))),
        h.small.attr("data-testid", "name-count").children(`${d.name.length}/20`),
        error !== "" && h.p.attr("data-testid", "name-error").children(error),
        h.div(
          h.span(`Theme: ${d.theme}`),
          h.button.attr("data-testid", "theme-light").on("click", Msg.ClickedTheme({ theme: "light" })).children("light"),
          h.button.attr("data-testid", "theme-dark").on("click", Msg.ClickedTheme({ theme: "dark" })).children("dark"),
          h.button.attr("data-testid", "density-toggle").on("click", Msg.ClickedDensity()).children("Toggle density"),
          h.p.attr("data-testid", "preview").children(`Preview: ${d.theme} / ${d.density}`)
        ),
        h.button.attr("data-testid", "save").on("click", Msg.ClickedSave()).children("Save")
      )
    )
  }
})

export const SettingsPage = SettingsPageNoDeps.pipe(
  Component.provide(Layer.mergeAll(GetSettings.layer, SaveSettings.layer, RetryLoad.layer, Query.layer()))
)
