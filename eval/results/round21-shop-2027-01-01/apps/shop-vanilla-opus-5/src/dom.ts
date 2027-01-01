// A small keyed renderer: describe the tree with `h`, and `patch` changes only what differs, so focus, typed text
// and half-finished clicks survive every update.

export type Node = { tag: string; key: string; props: Props; kids: string | Node[] };
type Props = {
  id?: string;                          // data-testid
  key?: string;                         // identity among siblings; defaults to tag + testid
  value?: string;                       // inputs
  disabled?: boolean;
  attrs?: Record<string, string>;
  onClick?: () => void;
  onInput?: (value: string) => void;
  onEnter?: () => void;
};
type Kid = Node | null | false;

export function h(tag: string, props: Props, kids: string | Kid[] = []): Node {
  return {
    tag, props,
    key: `${tag}|${props.key ?? props.id ?? ""}`,
    kids: typeof kids === "string" ? kids : kids.filter((k): k is Node => !!k),
  };
}

const drawn = new WeakMap<Element, Node>();

function create(node: Node): HTMLElement {
  const el = document.createElement(node.tag);
  if (node.props.id) el.dataset.testid = node.props.id;
  // Handlers are looked up when the event fires, so they are always those of the latest render.
  const props = () => drawn.get(el)?.props;
  if (node.tag === "button") {
    (el as HTMLButtonElement).type = "button";
    el.addEventListener("click", () => props()?.onClick?.());
  }
  if (node.tag === "input") {
    el.addEventListener("input", () => props()?.onInput?.((el as HTMLInputElement).value));
    el.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) props()?.onEnter?.(); });
  }
  return el;
}

function update(el: HTMLElement, node: Node): void {
  const before = drawn.get(el);
  drawn.set(el, node);
  const { attrs = {}, disabled = false, value } = node.props;
  for (const name of Object.keys(before?.props.attrs ?? {})) if (!(name in attrs)) el.removeAttribute(name);
  for (const [name, v] of Object.entries(attrs)) if (el.getAttribute(name) !== v) el.setAttribute(name, v);
  if (el instanceof HTMLButtonElement && el.disabled !== disabled) el.disabled = disabled;
  if (el instanceof HTMLInputElement && value !== undefined && el.value !== value) el.value = value;
  if (typeof node.kids === "string") {
    if (before?.kids !== node.kids) el.textContent = node.kids;
  } else {
    if (typeof before?.kids === "string") el.textContent = "";
    patch(el, node.kids);
  }
}

/** make `parent`'s children what `nodes` describes */
export function patch(parent: Element, nodes: Node[]): void {
  const old = new Map<string, HTMLElement>();
  for (const el of Array.from(parent.children)) {
    const was = drawn.get(el);
    if (was) old.set(was.key, el as HTMLElement);
  }
  const next = nodes.map(node => {
    const el = old.get(node.key) ?? create(node);
    old.delete(node.key);
    return el;
  });
  for (const el of old.values()) el.remove();
  let at = parent.firstChild;
  next.forEach((el, i) => {
    if (el === at) at = at.nextSibling;
    else parent.insertBefore(el, at);
    update(el, nodes[i]);
  });
}
