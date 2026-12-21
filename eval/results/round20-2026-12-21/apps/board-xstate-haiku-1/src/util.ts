export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type Outcome = { ok: true; value: unknown } | { ok: false; message: string };

/** XState sends `xstate.done.actor.<id>` or `xstate.error.actor.<id>` when a spawned promise settles. */
export function settledOf(event: unknown): { actorId: string; outcome: Outcome } {
  const e = event as { type: string; actorId: string; output?: unknown; error?: unknown };
  if (e.type.startsWith("xstate.error.actor.")) {
    return { actorId: e.actorId, outcome: { ok: false, message: errorMessage(e.error) } };
  }
  return { actorId: e.actorId, outcome: { ok: true, value: e.output } };
}

export function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
}
