// Small DOM helpers shared by the pages. Text is always set with textContent or text nodes, never innerHTML.

export type PageCtx = {
  /** The open-issue count shown on the issues tab. */
  setOpenCount(n: number): void;
  /** Opens the help page with `query` run and `hit` selected. */
  openHelp(query: string, hit: { id: number; name: string }): void;
};

type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, value);
  }
  node.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return node;
}

export function button(testid: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = h("button", { type: "button", "data-testid": testid }, text);
  b.addEventListener("click", onClick);
  return b;
}

export function textInput(testid: string, label: string, value = ""): HTMLInputElement {
  const input = h("input", { type: "text", "data-testid": testid, "aria-label": label });
  input.value = value;
  return input;
}

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
