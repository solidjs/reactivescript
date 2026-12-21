import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"

/** what a query shows: its value once loaded (writes laid over), or its last failure, or nothing yet */
export type Shown<A> = { value: A } | { error: string } | "loading"
export const shown = <A>(r: AsyncResult.AsyncResult<A, string>): Shown<A> =>
  AsyncResult.match(r, {
    onInitial: () => "loading" as const,
    onSuccess: ({ value }) => ({ value }),
    // asked again after failing: loading until the answer comes
    onFailure: (f) => (f.waiting ? "loading" as const : { error: Option.getOrElse(AsyncResult.error(f), () => "failed") })
  })
export const valueOf = <A>(r: AsyncResult.AsyncResult<A, string>) => {
  const s = shown(r)
  return typeof s === "object" && "value" in s ? s.value : undefined
}
