/** A declined request's message, and the number of the last request made before the decline. */
export type Failure = { message: string; at: number } | null;

/** What is left of `failure` once request number `id` is answered: only a request made after the decline clears it. */
export const afterAnswer = (failure: Failure, id: number): Failure => (failure && id > failure.at ? null : failure);
