export interface Page {
  root: HTMLElement;
  dispose(): void;
}

type Child = Node | string;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts: { testid?: string; cls?: string; text?: string } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (opts.testid) e.dataset.testid = opts.testid;
  if (opts.cls) e.className = opts.cls;
  if (opts.text !== undefined) e.textContent = opts.text;
  for (const c of children) e.append(c);
  return e;
}

export function button(testid: string, label: string, onClick: () => void, cls = "btn"): HTMLButtonElement {
  const b = el("button", { testid, cls, text: label });
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

export function input(testid: string, placeholder: string, onEnter: () => void): HTMLInputElement {
  const i = el("input", { testid, cls: "input" });
  i.type = "text";
  i.placeholder = placeholder;
  i.setAttribute("aria-label", placeholder);
  i.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      onEnter();
    }
  });
  return i;
}

export const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Replace an element's text only when it changed (keeps the DOM quiet). */
export function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

/** Show `node` inside `parent` with `text`, or take it out when `text` is empty. */
export function showMessage(parent: HTMLElement, node: HTMLElement, text: string, before: Node | null = null): void {
  if (text) {
    setText(node, text);
    if (node.parentNode !== parent) parent.insertBefore(node, before);
  } else if (node.parentNode) {
    node.remove();
  }
}
