// A very small keyed renderer. Pages are described as plain nodes and patched into the document, so an element that is
// still wanted stays the same element: focus, the caret and a half-finished click survive an answer landing.

type Props = {
  id?: string; // data-testid, and the key unless `key` is given
  key?: string | number;
  class?: string;
  text?: string;
  value?: string;
  disabled?: boolean;
  attrs?: Record<string, string>;
  onClick?: () => void;
  onInput?: (value: string) => void;
  onEnter?: () => void;
};
export type VNode = { tag: string; key: string; props: Props; children: VNode[] };
type Child = VNode | null | false;

export function h(tag: string, props: Props = {}, ...children: (Child | Child[])[]): VNode {
  return { tag, key: `${tag}:${props.key ?? props.id ?? props.class ?? ""}`, props, children: children.flat().filter(c => !!c) as VNode[] };
}

const keys = new WeakMap<Element, string>();
const attrNames = new WeakMap<Element, string[]>();

function setAttrs(el: HTMLElement, { id, class: cls, attrs }: Props): void {
  const next: Record<string, string> = { ...attrs };
  if (id) next["data-testid"] = id;
  if (cls) next["class"] = cls;
  for (const name of attrNames.get(el) ?? []) if (!(name in next)) el.removeAttribute(name);
  for (const [name, value] of Object.entries(next)) if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  attrNames.set(el, Object.keys(next));
}

function patch(el: HTMLElement, { props, children }: VNode): void {
  setAttrs(el, props);
  if (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) el.disabled = props.disabled ?? false;
  if (el instanceof HTMLInputElement && props.value !== undefined && el.value !== props.value) el.value = props.value;
  el.onclick = props.onClick ?? null;
  const { onInput, onEnter } = props;
  el.oninput = onInput ? () => onInput((el as HTMLInputElement).value) : null;
  el.onkeydown = onEnter ? e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); onEnter(); } } : null;
  if (props.text !== undefined) {
    if (el.textContent !== props.text) el.textContent = props.text;
  } else {
    patchChildren(el, children);
  }
}

export function patchChildren(parent: HTMLElement, children: VNode[]): void {
  const old = new Map<string, HTMLElement>();
  for (const el of parent.children) old.set(keys.get(el) ?? "", el as HTMLElement);
  const kept = children.map(node => {
    let el = old.get(node.key);
    if (el) old.delete(node.key);
    else {
      el = document.createElement(node.tag);
      if (el instanceof HTMLButtonElement) el.type = "button";
      keys.set(el, node.key);
    }
    return el;
  });
  // What is gone goes first, so that what stays does not have to move (moving an element drops its focus).
  const keep = new Set<Node>(kept);
  for (const child of [...parent.childNodes]) if (!keep.has(child)) child.remove();
  kept.forEach((el, i) => {
    const at = parent.childNodes[i] ?? null;
    if (at !== el) parent.insertBefore(el, at);
    patch(el, children[i]!);
  });
}
