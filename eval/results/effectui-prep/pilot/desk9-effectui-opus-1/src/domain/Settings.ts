import { Schema } from "effect"

export const Theme = Schema.Literals(["light", "dark"])
export type Theme = typeof Theme.Type

export const Density = Schema.Literals(["comfortable", "compact"])
export type Density = typeof Density.Type

export const Settings = Schema.Struct({ name: Schema.String, theme: Theme, density: Density })
export type Settings = typeof Settings.Type

export const maxNameLength = 20

// Counts what the user sees as characters, so an emoji counts once.
export const nameLength = (name: string): number => Array.from(name).length

export const nameError = (name: string): string | null => {
  if (name.trim() === "") return "Display name is required"
  const length = nameLength(name)
  return length > maxNameLength
    ? `Display name must be at most ${maxNameLength} characters, not ${length}`
    : null
}

export const describeSettings = (s: Settings): string => `${s.name} · ${s.theme} · ${s.density}`
