/** The message of a failed API call, for the screen. */
export const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
