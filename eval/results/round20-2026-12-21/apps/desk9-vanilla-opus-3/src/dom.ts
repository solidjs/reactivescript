export type Child = Node | string | null | undefined | false;

export interface Props {
  testid?: string;
  text?: string;
  cls?: string;
  type?: string;
  onClick?: (e: Event) => void;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.testid) el.dataset.testid = props.testid;
  if (props.cls) el.className = props.cls;
  if (props.text !== undefined) el.textContent = props.text;
  if (el instanceof HTMLButtonElement) el.type = "button";
  if (props.type && el instanceof HTMLInputElement) el.type = props.type;
  if (props.onClick) {
    const fn = props.onClick;
    el.addEventListener("click", e => fn(e));
  }
  append(el, children);
  return el;
}

export function append(el: Node, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
}

/** replace all children of `el` */
export function fill(el: Node, ...children: Child[]): void {
  while (el.firstChild) el.removeChild(el.firstChild);
  append(el, children);
}

/** set text only when it changed (keeps the DOM quiet) */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** show an error-ish line: hidden and empty when there is nothing to say */
export function setMessage(el: HTMLElement, text: string | null): void {
  setText(el, text ?? "");
  el.hidden = text === null;
}

export function message(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

/** make a non-button element clickable from the keyboard too */
export function activatable(el: HTMLElement, fn: () => void): void {
  el.tabIndex = 0;
  el.setAttribute("role", "button");
  el.addEventListener("click", () => fn());
  el.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fn();
    }
  });
}

/** run `fn` on Enter in an input */
export function onEnter(input: HTMLInputElement, fn: () => void): void {
  input.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      fn();
    }
  });
}
