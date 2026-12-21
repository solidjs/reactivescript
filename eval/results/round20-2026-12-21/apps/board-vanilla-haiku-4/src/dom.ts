/** Small DOM helpers: no framework, text is always set as text (never as HTML). */

export type Child = Node | string | null | undefined | false;

export interface Attrs {
  class?: string;
  testid?: string;
  type?: string;
  placeholder?: string;
  role?: string;
  disabled?: boolean;
  on?: Record<string, (e: Event) => void>;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node: HTMLElement = document.createElement(tag);
  if (attrs.class) node.className = attrs.class;
  if (attrs.testid) node.dataset.testid = attrs.testid;
  if (attrs.type) node.setAttribute("type", attrs.type);
  if (attrs.placeholder) node.setAttribute("placeholder", attrs.placeholder);
  if (attrs.role) node.setAttribute("role", attrs.role);
  if (attrs.disabled) node.setAttribute("disabled", "");
  for (const [type, fn] of Object.entries(attrs.on ?? {})) node.addEventListener(type, fn);
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c);
  }
  return node as HTMLElementTagNameMap[K];
}

/** A page the app can leave; once disposed it must not touch the DOM again. */
export interface Page {
  dispose(): void;
}

/** The text of whatever a rejected call gave us. */
export function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
