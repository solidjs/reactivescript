// Small helpers for building the page by hand: no framework, no innerHTML (all text goes in as text).

export type Child = Node | string | false | null | undefined;

export interface Attrs {
  /** becomes data-testid */
  test?: string;
  disabled?: boolean;
  hidden?: boolean;
  click?: () => void;
  input?: () => void;
  value?: string;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs.test !== undefined) node.setAttribute("data-testid", attrs.test);
  if (node instanceof HTMLButtonElement) {
    node.type = "button";
    if (attrs.disabled !== undefined) node.disabled = attrs.disabled;
  }
  if (node instanceof HTMLInputElement && attrs.value !== undefined) node.value = attrs.value;
  if (attrs.hidden !== undefined) node.hidden = attrs.hidden;
  if (attrs.click) node.addEventListener("click", attrs.click);
  if (attrs.input) node.addEventListener("input", attrs.input);
  for (const c of children) {
    if (c === false || c === null || c === undefined) continue;
    node.append(c);
  }
  return node;
}

/** an amount in cents as the brief writes it: `$4.50` */
export function usd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
