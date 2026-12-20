import { Effect } from 'effect'

const errorMessage = (cause: unknown): string =>
  cause instanceof Error ? cause.message : `${cause}`

export const attempt = <A>(
  request: () => Promise<A>,
): Effect.Effect<A, string> =>
  Effect.tryPromise({ try: request, catch: errorMessage })
