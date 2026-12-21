export type Child = Node | string | null | undefined | false;

export interface Props {
  testid?: string;
  text?: string;
  className?: string;
  onClick?: () => void;
  type?: string;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.testid) node.setAttribute("data-testid", props.testid);
  if (props.className) node.className = props.className;
  if (props.type && node instanceof HTMLButtonElement) node.type = props.type as "button";
  else if (node instanceof HTMLButtonElement) node.type = "button";
  if (props.type && node instanceof HTMLInputElement) node.type = props.type;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.onClick) node.addEventListener("click", props.onClick as () => void);
  append(node, children);
  return node;
}

export function append(node: Node, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
}

export function fill(node: Element, ...children: Child[]): void {
  node.replaceChildren();
  append(node, children);
}

export function input(testid: string, value: string, onInput: (v: string) => void, label?: string): HTMLInputElement {
  const i = el("input", { testid, type: "text" });
  i.value = value;
  if (label) i.setAttribute("aria-label", label);
  i.addEventListener("input", () => onInput(i.value));
  return i;
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return String(e);
}

export interface Page {
  root: HTMLElement;
  dispose(): void;
}
