import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"

/** what a query shows: its value once loaded (writes laid over), or its error, or nothing yet */
export type Shown<A> = { value: A } | { error: string } | "loading"
export const shown = <A>(r: AsyncResult.AsyncResult<A, string>): Shown<A> =>
  Option.match(AsyncResult.value(r), {
    onSome: (value) => ({ value }),
    onNone: () =>
      AsyncResult.isFailure(r) && !r.waiting
        ? { error: Option.getOrElse(AsyncResult.error(r), () => "failed") }
        : "loading"
  })
export const valueOf = <A>(r: AsyncResult.AsyncResult<A, string>) => Option.getOrUndefined(AsyncResult.value(r))
