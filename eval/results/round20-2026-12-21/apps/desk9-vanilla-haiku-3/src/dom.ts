// Small DOM helper. Text always goes in through textContent, never innerHTML,
// so server-provided strings cannot inject markup.

export type Child = Node | string | null | undefined | false;

export interface Opts {
  testid?: string;
  cls?: string;
  text?: string;
  value?: string;
  attrs?: Record<string, string>;
  onClick?: () => void;
  onInput?: () => void;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts: Opts = {},
  ...kids: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag) as HTMLElementTagNameMap[K];
  if (opts.testid !== undefined) node.dataset.testid = opts.testid;
  if (opts.cls !== undefined) node.className = opts.cls;
  if (opts.text !== undefined) node.textContent = opts.text;
  if (opts.attrs) {
    for (const [name, value] of Object.entries(opts.attrs)) node.setAttribute(name, value);
  }
  if (opts.onClick) {
    const click = opts.onClick;
    node.addEventListener("click", () => click());
  }
  if (opts.onInput) {
    const input = opts.onInput;
    // Both events, so the page follows whichever one the browser fires for typing.
    node.addEventListener("input", () => input());
    node.addEventListener("change", () => input());
  }
  if (opts.value !== undefined && node instanceof HTMLInputElement) node.value = opts.value;
  for (const kid of kids) {
    if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
  }
  return node;
}
