import { Context, Effect, Layer } from "effect"
import * as api from "../api.js"
import { ApiError, toApiError } from "../domain/ApiError.ts"
import type { Settings } from "../domain/Settings.ts"

const call = <A>(run: () => Promise<A>): Effect.Effect<A, ApiError> =>
  Effect.tryPromise({ try: run, catch: toApiError })

// The current user's settings on the server.
export class UserSettings extends Context.Service<UserSettings, {
  readonly load: Effect.Effect<Settings, ApiError>
  save(settings: Settings): Effect.Effect<Settings, ApiError>
}>()("app/UserSettings") {
  static readonly layer = Layer.succeed(UserSettings, {
    load: call(() => api.loadSettings()),
    save: (settings) => call(() => api.saveSettings(settings))
  })
}
