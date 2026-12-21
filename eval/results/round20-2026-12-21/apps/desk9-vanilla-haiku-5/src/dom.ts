// Small DOM helpers. Everything is built with createElement and textContent, never innerHTML,
// so server text cannot inject markup.

export interface Attrs {
  testid?: string;
  cls?: string;
}

export function h(tag: string, attrs: Attrs = {}, ...children: Array<Node | string>): HTMLElement {
  const el = document.createElement(tag);
  if (attrs.testid !== undefined) el.dataset.testid = attrs.testid;
  if (attrs.cls !== undefined) el.className = attrs.cls;
  el.append(...children);
  return el;
}

export function btn(text: string, testid: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.dataset.testid = testid;
  b.addEventListener("click", () => onClick());
  return b;
}

export function input(
  testid: string,
  label: string,
  value: string,
  onInput?: (v: string) => void,
): HTMLInputElement {
  const i = document.createElement("input");
  i.type = "text";
  i.value = value;
  i.dataset.testid = testid;
  i.setAttribute("aria-label", label);
  i.addEventListener("input", () => onInput?.(i.value));
  return i;
}

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Runs fn and turns a synchronous throw into a rejected promise. */
export function attempt<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>(resolve => resolve(fn()));
}
