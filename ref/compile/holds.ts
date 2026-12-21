// AC-1i (#126): an action owns the answers it holds. `let b = ask()` that the body later awaits is observed as it is bound,
// so a rejection that lands before its `await` is not a global unhandled rejection — the `await b catch …` still receives
// it where it is consumed. When the body ends (a `return`, a throw, or its last statement) without consuming `b`, a
// rejection of `b`, now or later, is reported (`reportError`), so an abandoned failure stays diagnosable.

/** `answer`: the promise a held value settles as (a flight's first answer); `report`: where an unconsumed rejection goes. */
export function holds(answer: (v: unknown) => unknown, report: (e: unknown) => void) {
  const own = new Map<unknown, boolean>();   // held value → consumed
  return {
    own<T>(v: T): T { const p = answer(v); if (p && typeof (p as Promise<unknown>).then === "function") { (p as Promise<unknown>).then(undefined, () => {}); own.set(v, false); } return v; },
    take<T>(v: T): T { if (own.has(v)) own.set(v, true); return v; },
    end() { for (const [v, taken] of own) if (!taken) Promise.resolve(answer(v)).then(undefined, report); own.clear(); },
  };
}

/** The line an unconsumed rejection adds to the effect log (`fmt` of its message). */
export const reportLine = (fmt: (v: unknown) => string, e: unknown) => `reportError(${fmt(e instanceof Error ? e.message : e)})`;
