import { Context, Effect, Layer } from "effect"
import * as Api from "../api.js"

/**
 * The backend's API as a service, so the components name what they need and
 * the Layer is the one place it is wired.
 */
export class Backend extends Context.Service<Backend, typeof Api>()("issues/Backend") {
  static readonly layer = Layer.succeed(Backend, Backend.of(Api))
}

/** The message of a failure, as the server or the network gave it. */
export const reasonOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

/** A promise as an Effect whose failure is the server's message. */
export const promised = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: reasonOf })

/** One backend call, read through the service. Failures carry the message. */
export const call = <A>(run: (api: typeof Api) => Promise<A>) =>
  Effect.gen(function*() {
    const api = yield* Backend
    return yield* promised(() => run(api))
  })
