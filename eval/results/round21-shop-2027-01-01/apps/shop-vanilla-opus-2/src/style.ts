const CSS = `
.shop { max-width: 40rem; margin: 0 auto; padding: 1rem; font: 1rem/1.5 system-ui, sans-serif; }
.shop ul { list-style: none; margin: 0; padding: 0; }
.shop li, .shop .shop-row { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin: .5rem 0; }
.shop [aria-current], .shop [aria-pressed="true"] { font-weight: bold; }
.shop [role="alert"] { color: #b00020; }
`;

export function addStyle(): void {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
}
