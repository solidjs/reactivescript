// Small DOM helpers shared by the pages.

type Child = Node | string;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...kids: Child[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "testid") e.dataset.testid = v;
    else if (k === "class") e.className = v;
    else if (k === "fk") e.dataset.fk = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids);
  return e;
}

export function btn(testid: string, text: string, onClick: () => void, opts: { title?: string; fk?: string; disabled?: boolean } = {}): HTMLButtonElement {
  const b = el("button", { type: "button", testid }, text);
  if (opts.title) b.title = opts.title;
  if (opts.fk) b.dataset.fk = opts.fk;
  if (opts.disabled) b.disabled = true;
  b.addEventListener("click", onClick);
  return b;
}

/** a text input that runs `onEnter` when Enter is pressed */
export function input(testid: string, placeholder: string, label: string, onEnter: () => void): HTMLInputElement {
  const i = el("input", { type: "text", testid, placeholder, "aria-label": label, autocomplete: "off" });
  i.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); onEnter(); }
  });
  return i;
}

export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try { return JSON.stringify(e) ?? String(e); } catch { return String(e); }
}

/** call an API function, turning a synchronous throw into a rejection */
export function call<T>(f: () => Promise<T>): Promise<T> {
  try { return Promise.resolve(f()); } catch (e) { return Promise.reject(e); }
}

/** run a re-render inside `host`, keeping keyboard focus on the "same" control (matched by data-fk) */
export function keepFocus(host: HTMLElement, f: () => void): void {
  const active = document.activeElement;
  const fk = active instanceof HTMLElement && host.contains(active) ? active.dataset.fk : undefined;
  f();
  if (fk && !(document.activeElement instanceof HTMLElement && document.activeElement.isConnected && host.contains(document.activeElement))) {
    const next = host.querySelector<HTMLElement>(`[data-fk="${CSS.escape(fk)}"]`);
    if (next && !(next as HTMLButtonElement).disabled) next.focus();
  }
}

/** replace an element's children */
export function fill(parent: Element, ...kids: Child[]): void {
  parent.replaceChildren(...kids);
}
