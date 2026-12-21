export type Kid = Node | string | null | undefined | false;

export interface Opts {
  testid?: string;
  value?: string;
  placeholder?: string;
  hidden?: boolean;
  onClick?: () => void;
  onInput?: (value: string) => void;
}

/** Small typed helper for building DOM. Text always goes in as text nodes, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts: Opts = {},
  ...kids: Kid[]
): HTMLElementTagNameMap[K] {
  const node: HTMLElement = document.createElement(tag);
  if (opts.testid !== undefined) node.setAttribute("data-testid", opts.testid);
  if (opts.value !== undefined && node instanceof HTMLInputElement) node.value = opts.value;
  if (opts.placeholder !== undefined && node instanceof HTMLInputElement) node.placeholder = opts.placeholder;
  if (opts.hidden) node.hidden = true;
  if (opts.onClick) {
    const click = opts.onClick;
    node.addEventListener("click", () => click());
  }
  if (opts.onInput) {
    const input = opts.onInput;
    node.addEventListener("input", () => input((node as HTMLInputElement).value));
  }
  for (const kid of kids) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid);
  }
  return node as HTMLElementTagNameMap[K];
}
