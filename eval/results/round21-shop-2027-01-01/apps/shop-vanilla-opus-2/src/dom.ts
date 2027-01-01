/** Small DOM helpers. Nodes are kept and updated in place, so focus and half-made clicks survive a render. */

type Props = { testid?: string; text?: string; class?: string; role?: string; onclick?: () => void };

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Node[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.testid) node.dataset.testid = props.testid;
  if (props.class) node.className = props.class;
  if (props.role) node.setAttribute("role", props.role);
  if (props.text !== undefined) node.textContent = props.text;
  if (props.onclick) node.addEventListener("click", props.onclick);
  node.append(...children);
  return node;
}

export function button(testid: string, text: string, onclick: () => void): HTMLButtonElement {
  const node = el("button", { testid, text, onclick });
  node.type = "button";
  return node;
}

export function setText(node: HTMLElement, text: string): HTMLElement {
  if (node.textContent !== text) node.textContent = text;
  return node;
}

/** Makes `nodes` (falsy ones skipped) the children of `parent`, leaving alone those already in place. */
export function setChildren(parent: HTMLElement, nodes: (Node | false | null)[]): void {
  const wanted = nodes.filter((n): n is Node => !!n);
  const keep = new Set(wanted);
  for (const child of [...parent.childNodes]) if (!keep.has(child)) child.remove();
  wanted.forEach((node, i) => {
    const at = parent.childNodes[i] ?? null;
    if (at !== node) parent.insertBefore(node, at);
  });
}

/** Rows kept by key: an item seen before gets its old row back, updated. */
export function keyedRows<T, R extends { node: Node }>(key: (item: T) => string | number, create: (item: T) => R, update: (row: R, item: T) => void) {
  let rows = new Map<string | number, R>();
  return (items: T[]): Node[] => {
    const next = new Map<string | number, R>();
    for (const item of items) {
      const row = rows.get(key(item)) ?? create(item);
      update(row, item);
      next.set(key(item), row);
    }
    rows = next;
    return [...next.values()].map(r => r.node);
  };
}

export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
