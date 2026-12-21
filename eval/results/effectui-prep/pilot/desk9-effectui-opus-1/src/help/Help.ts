import { Context, Effect, Layer } from "effect"
import * as api from "../api.js"
import { ApiError, toApiError } from "../domain/ApiError.ts"
import type { HelpItem, Hit } from "../domain/HelpItem.ts"

const call = <A>(run: () => Promise<A>): Effect.Effect<A, ApiError> =>
  Effect.tryPromise({ try: run, catch: toApiError })

// The help catalogue.
export class Help extends Context.Service<Help, {
  search(q: string): Effect.Effect<ReadonlyArray<Hit>, ApiError>
  item(id: number): Effect.Effect<HelpItem | null, ApiError>
}>()("app/Help") {
  static readonly layer = Layer.succeed(Help, {
    search: (q) => call(() => api.search(q)),
    item: (id) => call(() => api.fetchItem(id))
  })
}
