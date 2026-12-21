import { Schema } from "effect"

// The backend declined a request or could not be reached. `message` is the
// server's own wording, which the views show as is.
export class ApiError extends Schema.TaggedError<ApiError>()("ApiError", {
  message: Schema.String
}) {}

export const toApiError = (cause: unknown): ApiError =>
  new ApiError({
    message: cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "request failed"
  })
