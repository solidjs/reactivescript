// Small DOM helpers shared by the pages. Text is always set as text, never as HTML.

type Kid = Node | string | null | undefined | false;

/**
 * Creates an element. `props` holds attributes, `on` holds event listeners, and `disabled` sets the property.
 * Props that are false, null or undefined are skipped. Children that are null, undefined or false are skipped.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...kids: Kid[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "on") {
      for (const [type, fn] of Object.entries(value as Record<string, EventListener>)) {
        el.addEventListener(type, fn);
      }
    } else if (key === "disabled") {
      (el as HTMLButtonElement).disabled = true;
    } else {
      el.setAttribute(key, value === true ? "" : String(value));
    }
  }
  el.append(...kids.filter((k): k is Node | string => k !== null && k !== undefined && k !== false));
  return el;
}

/** The message of a rejected call. */
export function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
