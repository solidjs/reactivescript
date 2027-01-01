export const STYLES = `
.corner-shop { max-width: 44rem; margin: 0 auto; padding: 1rem; font: 1rem/1.5 system-ui, sans-serif; }
.corner-shop .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.corner-shop header { justify-content: space-between; border-bottom: 1px solid #ccc; padding-bottom: 0.5rem; }
.corner-shop ul { list-style: none; margin: 0.5rem 0; padding: 0; }
.corner-shop li { padding: 0.25rem 0; }
.corner-shop li > span { flex: 1; }
.corner-shop button, .corner-shop input { font: inherit; padding: 0.25rem 0.75rem; }
.corner-shop [aria-current], .corner-shop [aria-pressed="true"] { font-weight: bold; }
.corner-shop [data-testid="order"] { width: 100%; text-align: left; }
.corner-shop .totals { margin: 1rem 0; }
.corner-shop [data-testid="total"] { font-weight: bold; }
.corner-shop [role="alert"] { color: #b00020; }
`;
