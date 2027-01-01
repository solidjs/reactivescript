// Small DOM helpers. Elements are made once and updated in place, so an answer landing mid-click or mid-typing never
// replaces the button being pressed or the input being typed into.

export const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, testid = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (testid) node.dataset.testid = testid;
  if (text) node.textContent = text;
  return node;
}

export function button(testid: string, label: string, onClick: () => void): HTMLButtonElement {
  const node = el("button", testid, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

/** an element whose appearance is announced to screen readers */
export function announced(testid: string, role: "alert" | "status"): HTMLElement {
  const node = el("p", testid);
  node.setAttribute("role", role);
  return node;
}

export function setText<T extends HTMLElement>(node: T, text: string): T {
  if (node.textContent !== text) node.textContent = text;
  return node;
}

/** make `parent`'s children exactly `nodes` (falsy ones left out), leaving those already in place untouched */
export function setChildren(parent: HTMLElement, nodes: (Node | null | false)[]): void {
  const wanted = nodes.filter((n): n is Node => !!n);
  const keep = new Set(wanted);
  for (const child of [...parent.childNodes]) if (!keep.has(child)) child.remove();
  let at = parent.firstChild;
  for (const node of wanted) {
    if (node === at) at = at.nextSibling;
    else parent.insertBefore(node, at);
  }
}

export type Row<T> = { node: HTMLElement; update(item: T): void };

/** a `<ul>` of rows that keeps each key's row between updates */
export function keyedList<T>(key: (item: T) => string | number, create: (first: T) => Row<T>) {
  const node = el("ul");
  let rows = new Map<string | number, Row<T>>();
  return {
    node,
    update(items: readonly T[]): void {
      const next = new Map<string | number, Row<T>>();
      for (const item of items) {
        const k = key(item);
        const row = rows.get(k) ?? create(item);
        row.update(item);
        next.set(k, row);
      }
      rows = next;
      setChildren(node, [...rows.values()].map(r => r.node));
    },
  };
}
