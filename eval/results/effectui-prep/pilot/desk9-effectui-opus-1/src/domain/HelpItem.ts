import { Schema } from "effect"

export const Hit = Schema.Struct({ id: Schema.Number, name: Schema.String })
export type Hit = typeof Hit.Type

export const HelpItem = Schema.Struct({ id: Schema.Number, name: Schema.String, blurb: Schema.String })
export type HelpItem = typeof HelpItem.Type

// The smallest query that is sent to the server.
export const minQueryLength = 2
