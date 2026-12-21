type Child = Node | string | null | undefined | false;

export interface Props {
  testid?: string;
  cls?: string;
  text?: string;
  label?: string;
  disabled?: boolean;
  onClick?: (ev: Event) => void;
}

/** Create an element with a few common properties and children. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.testid) el.setAttribute("data-testid", props.testid);
  if (props.cls) el.className = props.cls;
  if (props.label) el.setAttribute("aria-label", props.label);
  if (props.text !== undefined) el.textContent = props.text;
  if (props.disabled !== undefined && "disabled" in el) (el as HTMLButtonElement).disabled = props.disabled;
  if (el instanceof HTMLButtonElement) el.type = "button";
  if (props.onClick) el.addEventListener("click", props.onClick);
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** A text input that runs `onEnter` when Enter is pressed. */
export function input(testid: string, placeholder: string, onEnter: () => void): HTMLInputElement {
  const el = h("input", { testid });
  el.type = "text";
  el.placeholder = placeholder;
  el.setAttribute("aria-label", placeholder);
  el.addEventListener("keydown", ev => { if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); onEnter(); } });
  return el;
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return "unknown error";
}

/** Replace all children of `el`. */
export function fill(el: Element, ...children: Child[]): void {
  el.replaceChildren(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
}
