// Small DOM helpers. Text always goes in through textContent, never innerHTML, so card titles
// and server messages can't inject markup.

export type Handler = (e: Event) => void;
export type Child = Node | string | null | undefined | false | readonly Child[];

export interface Attrs {
  text?: string;
  on?: Record<string, Handler | undefined>;
  [attr: string]: unknown;
}

function appendAll(parent: Node, children: readonly Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) parent.appendChild(child);
    else if (typeof child === "string") parent.appendChild(document.createTextNode(child));
    else appendAll(parent, child);
  }
}

/** Build an element. `text` sets textContent, `on` binds event listeners, `disabled` and `hidden` are
 *  properties, anything else is an attribute. Falsy children (null, undefined, false) are skipped. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "text") node.textContent = String(value);
    else if (key === "on") {
      for (const [type, handler] of Object.entries(value as Record<string, Handler | undefined>)) {
        if (handler) node.addEventListener(type, handler);
      }
    } else if (key === "disabled" || key === "hidden") Reflect.set(node, key, true);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  appendAll(node, children);
  return node;
}

/** The message of a rejected call, whatever was thrown. */
export function messageOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return String(error);
}
