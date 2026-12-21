export const css = `
:root {
  font-family: system-ui, sans-serif;
  color: #1d2330;
  background: #f6f7f9;
}
body {
  margin: 0;
}
.desk {
  max-width: 1100px;
  margin: 0 auto;
  padding: 16px;
}
.tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid #d0d4dc;
  margin-bottom: 16px;
}
.tabs button {
  border: 0;
  background: none;
  padding: 8px 14px;
  cursor: pointer;
  border-bottom: 2px solid transparent;
}
.tabs button[aria-selected="true"] {
  border-bottom-color: #3b5bdb;
  font-weight: 600;
}
.toolbar,
.inline,
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin: 8px 0;
}
.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
  gap: 16px;
}
@media (max-width: 720px) {
  .columns {
    grid-template-columns: 1fr;
  }
}
ul {
  list-style: none;
  padding: 0;
  margin: 0;
}
.row {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 2px 0;
}
.row .issue {
  flex: 1;
  text-align: left;
  background: none;
  border: 1px solid transparent;
  padding: 4px 6px;
  cursor: pointer;
}
.row.selected .issue {
  border-color: #3b5bdb;
  background: #edf2ff;
}
.hit button {
  background: none;
  border: 0;
  padding: 4px 0;
  cursor: pointer;
  text-align: left;
  width: 100%;
}
.hit.selected button {
  font-weight: 600;
}
.detail,
.item,
.results,
.list {
  background: #fff;
  border: 1px solid #e0e3ea;
  border-radius: 6px;
  padding: 12px;
}
.label {
  display: inline-block;
  background: #e7f5ff;
  border-radius: 10px;
  padding: 1px 8px;
  margin-right: 4px;
}
.comment.sending {
  color: #6b7280;
}
.muted {
  color: #6b7280;
}
.error {
  color: #c92a2a;
}
`;
