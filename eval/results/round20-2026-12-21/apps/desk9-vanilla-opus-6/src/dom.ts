type Child = Node | string | null | undefined | false;

/** Create an element with attributes and children. `testid` sets data-testid. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined) continue;
    if (k === "testid") node.setAttribute("data-testid", v);
    else if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  append(node, ...children);
  return node;
}

export function append(parent: Node, ...children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    parent.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
}

/** Replace all children of `parent`. */
export function fill(parent: Node, ...children: Child[]): void {
  while (parent.firstChild) parent.removeChild(parent.firstChild);
  append(parent, ...children);
}

export function button(testid: string | undefined, label: string, onClick: () => void, cls?: string): HTMLButtonElement {
  const b = el("button", { type: "button", testid, class: cls }, label);
  b.addEventListener("click", onClick);
  return b;
}

export function textInput(testid: string, value: string, label: string): HTMLInputElement {
  const i = el("input", { type: "text", testid, "aria-label": label, autocomplete: "off" });
  i.value = value;
  return i;
}

/** Run `fn` when Enter is pressed in `input`. */
export function onEnter(input: HTMLInputElement, fn: () => void): void {
  input.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      fn();
    }
  });
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err) ?? String(err);
  } catch {
    return String(err);
  }
}
