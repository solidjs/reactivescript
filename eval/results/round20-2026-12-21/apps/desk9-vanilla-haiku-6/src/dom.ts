export type Child = Node | string | null | undefined | false;

type Props = Record<string, unknown>;

/** Create an element. `onXxx` keys attach event listeners; `value` sets an input's value; `class` sets className. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2), value as EventListener);
    } else if (key === "value") {
      (node as HTMLInputElement).value = String(value);
    } else if (key === "class") {
      node.className = String(value);
    } else {
      node.setAttribute(key, value === true ? "" : String(value));
    }
  }
  node.append(...compact(children));
  return node;
}

export function compact<T>(items: ReadonlyArray<T | null | undefined | false>): T[] {
  return items.filter((item): item is T => item !== null && item !== undefined && item !== false);
}

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
