// The orders page: the orders, and the selected order's detail. Leaving the page ends `signal`; selecting another
// order ends the detail's own signal, so the old order's answers and errors have nowhere to land.
import * as api from "./api";
import type { Line, Order } from "./api";
import { cart, usd } from "./cart";
import { button, child, errorMessage, h, latest } from "./dom";

type List = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; orders: Order[] };

export function ordersPage(signal: AbortSignal): HTMLElement {
  let list: List = { status: "loading" };
  const cancelling = new Map<number, number>();   // order id -> cancels of it in the air
  let selected: number | null = null;
  const nextDetail = latest(signal);
  const listEl = h("div", { testid: "orders" });
  const detailEl = h("div", { testid: "order-detail" });
  let detail: Detail | null = null;

  async function load() {
    try {
      const orders = await api.fetchOrders();
      if (signal.aborted) return;
      list = { status: "ok", orders };
    } catch (e) {
      if (signal.aborted) return;
      list = { status: "error", message: errorMessage(e) };
    }
    render();
  }
  const statusOf = (o: Order) => (cancelling.get(o.id) ? "cancelled" : o.status);

  function render() {
    if (list.status === "loading") listEl.replaceChildren(h("p", null, "loading orders"));
    else if (list.status === "error") listEl.replaceChildren(h("p", null, `orders error: ${list.message}`));
    else listEl.replaceChildren(h("ul", null, ...list.orders.map(o => h("li", null,
      button("order", `#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o)}`, () => select(o.id))))));
    const o = list.status === "ok" ? list.orders.find(x => x.id === selected) : undefined;
    if (!o || !detail) detailEl.replaceChildren(h("p", null, "select an order"));
    else detail.render(statusOf(o));
  }

  function select(id: number) {
    selected = id;
    detail = new Detail(id, nextDetail(), detailEl, { cancel, rerender: render });
    render();
  }

  async function cancel(id: number, d: Detail) {
    d.cancelError = "";
    cancelling.set(id, (cancelling.get(id) ?? 0) + 1);
    render();
    try {
      await api.cancelOrder(id);
      if (signal.aborted) return;
      // keep showing it cancelled until the list says so
      try { const orders = await api.fetchOrders(); if (!signal.aborted) list = { status: "ok", orders }; } catch { /* the list stays */ }
    } catch (e) {
      if (!d.signal.aborted) d.cancelError = errorMessage(e);
    }
    cancelling.set(id, (cancelling.get(id) ?? 1) - 1);
    if (signal.aborted) return;
    render();
  }

  const off = cart.subscribe(render);
  signal.addEventListener("abort", off);
  void load();
  render();
  return h("section", null, listEl, detailEl);
}

type Lines = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; lines: Line[] };

class Detail {
  lines: Lines = { status: "loading" };
  cancelError = "";
  reorderError = "";
  signal: AbortSignal;
  constructor(public id: number, signal: AbortSignal, private el: HTMLElement,
    private page: { cancel: (id: number, d: Detail) => Promise<void>; rerender: () => void }) {
    this.signal = child(signal).signal;
    void this.load();
  }
  async load() {
    try {
      const d = await api.fetchOrder(this.id);
      if (this.signal.aborted) return;
      this.lines = { status: "ok", lines: d.lines };
    } catch (e) {
      if (this.signal.aborted) return;
      this.lines = { status: "error", message: errorMessage(e) };
    }
    this.page.rerender();
  }
  render(status: string) {
    const l = this.lines;
    const body = l.status === "loading" ? [h("p", null, "loading order")]
      : l.status === "error" ? [h("p", null, `order error: ${l.message}`)]
      : [h("ul", null, ...l.lines.map(x => h("li", { testid: "order-line" }, `${x.name} × ${x.qty}`))),
        ...(status === "placed" ? [button("cancel", "cancel", () => void this.page.cancel(this.id, this))] : []), " ",
        (() => { const b = button("reorder", "reorder", () => this.reorder(l.lines)); b.disabled = !cart.canChange; return b; })()];
    this.el.replaceChildren(h("h2", null, `order #${this.id}`), h("p", null, status), ...body,
      ...(this.cancelError ? [h("p", null, `cancel error: ${this.cancelError}`)] : []),
      ...(this.reorderError ? [h("p", null, `reorder error: ${this.reorderError}`)] : []));
  }
  reorder(lines: Line[]) {
    this.reorderError = "";
    void cart.change({ kind: "reorder", id: this.id, lines }, m => { if (!this.signal.aborted) { this.reorderError = m; this.page.rerender(); } });
  }
}
