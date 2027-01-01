type Options = { testid?: string; text?: string; className?: string; role?: string };

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, options: Options = {}, children: Node[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.testid) node.dataset.testid = options.testid;
  if (options.text !== undefined) node.textContent = options.text;
  if (options.className) node.className = options.className;
  if (options.role) node.setAttribute("role", options.role);
  node.append(...children);
  return node;
}

export function button(testid: string, text: string, onClick: () => void): HTMLButtonElement {
  const node = el("button", { testid, text });
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

export function setText(node: Node, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * Makes `nodes` the children of `parent`, leaving alone the ones already in place, so that focus and a press in
 * progress survive an update.
 */
export function setChildren(parent: Element, nodes: (Node | false | null)[]): void {
  const wanted = nodes.filter((n): n is Node => !!n);
  const keep = new Set(wanted);
  for (const child of [...parent.childNodes]) if (!keep.has(child)) child.remove();
  let at = parent.firstChild;
  for (const node of wanted) {
    if (node === at) at = at.nextSibling;
    else parent.insertBefore(node, at);
  }
}

/** Shows the texts one per line, and returns the node, or null when there is nothing to show. */
export function messages(node: HTMLElement, texts: string[]): HTMLElement | null {
  while (node.children.length > texts.length) node.lastElementChild!.remove();
  while (node.children.length < texts.length) node.append(el("div"));
  texts.forEach((text, i) => setText(node.children[i]!, text));
  return texts.length ? node : null;
}

export type Row<T> = { node: HTMLElement; update(item: T): void };

/** A list whose rows are kept by key from one render to the next. */
export function keyedList<T>(
  parent: HTMLElement, keyOf: (item: T) => string | number, create: (item: T) => Row<T>,
): (items: T[]) => void {
  let rows = new Map<string | number, Row<T>>();
  return items => {
    const next = new Map<string | number, Row<T>>();
    for (const item of items) {
      const key = keyOf(item);
      const row = rows.get(key) ?? create(item);
      row.update(item);
      next.set(key, row);
    }
    rows = next;
    setChildren(parent, [...next.values()].map(r => r.node));
  };
}
