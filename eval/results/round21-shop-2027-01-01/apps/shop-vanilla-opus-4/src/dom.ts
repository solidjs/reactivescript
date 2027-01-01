/** Small DOM helpers. Updates touch only what changed, so focus and half-finished clicks survive a re-render. */

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, testId?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (testId) node.dataset.testid = testId;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(testId: string, label: string, onClick?: () => void): HTMLButtonElement {
  const node = el("button", testId, label);
  node.type = "button";
  if (onClick) node.addEventListener("click", onClick);
  return node;
}

/** an element announced by screen readers when it appears */
export function alertBox(testId?: string): HTMLElement {
  const node = el("p", testId);
  node.className = "error";
  node.setAttribute("role", "alert");
  return node;
}

export function setText<T extends Node>(node: T, text: string): T {
  if (node.textContent !== text) node.textContent = text;
  return node;
}

/** makes `nodes` (skipping null) the children of `parent`, leaving those already in place alone */
export function setChildren(parent: Element, nodes: (Node | null)[]): void {
  const want = nodes.filter((n): n is Node => n !== null);
  const keep = new Set(want);
  for (const child of [...parent.childNodes]) if (!keep.has(child)) child.remove();
  want.forEach((node, i) => {
    const at = parent.childNodes[i] ?? null;
    if (at !== node) parent.insertBefore(node, at);
  });
}

export type Row<T> = { node: HTMLElement; update(item: T): void };

/** one row per item, each kept for as long as its key is in the list */
export function keyedRows<T, K>(keyOf: (item: T) => K, create: (key: K) => Row<T>): (items: readonly T[]) => HTMLElement[] {
  let rows = new Map<K, Row<T>>();
  return items => {
    const next = new Map<K, Row<T>>();
    for (const item of items) {
      const key = keyOf(item);
      const row = rows.get(key) ?? create(key);
      row.update(item);
      next.set(key, row);
    }
    rows = next;
    return [...next.values()].map(r => r.node);
  };
}

export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
