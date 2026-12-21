import { Context, Effect, Layer } from "effect"

// The server's message for a failed request. Anything that is not an Error is
// reported as text so that a rejection is never lost.
export const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error)

// Every request to the backend goes through `call`: a rejected promise becomes
// a typed failure carrying the message the page shows.
export class Backend extends Context.Service<Backend, {
  readonly call: <A>(request: () => Promise<A>) => Effect.Effect<A, string>
}>()("desk/Backend") {
  static readonly layer = Layer.succeed(Backend, Backend.of({
    call: (request) => Effect.tryPromise({ try: request, catch: errorMessage })
  }))
}
