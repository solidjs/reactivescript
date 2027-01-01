import { Effect, Schema } from "effect"

/** A request that failed, or that the server declined. */
export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", { message: Schema.String }) {}

export const request = <A>(send: () => Promise<A>): Effect.Effect<A, ApiError> =>
  Effect.tryPromise({
    try: send,
    catch: (cause) => new ApiError({ message: cause instanceof Error ? cause.message : String(cause) })
  })
