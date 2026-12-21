// Small DOM helpers. Text is always set with textContent, never innerHTML.

export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: { testid?: string; text?: string } = {},
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (options.testid !== undefined) {
    element.setAttribute("data-testid", options.testid);
  }
  if (options.text !== undefined) {
    element.textContent = options.text;
  }
  return element;
}

export function button(testid: string, text: string, onClick: () => void): HTMLButtonElement {
  const element = node("button", { testid, text });
  element.type = "button";
  element.addEventListener("click", onClick);
  return element;
}

export function textInput(testid: string, label: string, value = ""): HTMLInputElement {
  const element = node("input", { testid });
  element.type = "text";
  element.value = value;
  element.setAttribute("aria-label", label);
  return element;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
