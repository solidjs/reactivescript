type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { testid?: string; text?: string; cls?: string; onClick?: (e: Event) => void; type?: string } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (props.testid) e.setAttribute("data-testid", props.testid);
  if (props.cls) e.className = props.cls;
  if (props.type && (e instanceof HTMLButtonElement || e instanceof HTMLInputElement)) e.type = props.type;
  if (tag === "button" && !props.type) (e as HTMLButtonElement).type = "button";
  if (props.text !== undefined) e.textContent = props.text;
  if (props.onClick) e.addEventListener("click", props.onClick);
  for (const c of children) if (c) e.append(c);
  return e;
}

export function input(testid: string, value = "", onInput?: (v: string) => void, onEnter?: () => void): HTMLInputElement {
  const i = h("input", { testid, type: "text" });
  i.value = value;
  if (onInput) i.addEventListener("input", () => onInput(i.value));
  if (onEnter) i.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); onEnter(); } });
  return i;
}

export function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

/** A page: mounted into a container; dispose() detaches and silences late answers. */
export interface Page { el: HTMLElement; dispose(): void }
