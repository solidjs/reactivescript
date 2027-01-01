// The orders page: the list, the selected order's lines, cancelling and ordering again. Leaving the page discards it.
import { cancelOrder, fetchOrder, fetchOrders } from "./api.js";
import type { Line, Order } from "./api.js";
import { el, usd } from "./dom";
import { errorText } from "./store";
import type { Page, Store } from "./store";

type Detail = { state: "loading" } | { state: "ready"; lines: Line[] } | { state: "error"; message: string };

export function ordersPage(store: Store): Page {
  let alive = true;
  let orders: Order[] | null = null;
  let listError: string | null = null;
  let selected: number | null = null;
  let detail: Detail = { state: "loading" };
  let detailRequest = 0;
  let cancelError: string | null = null;
  let reorderError: string | null = null;

  const list = el("div", { test: "orders" });
  const detailBox = el("div", { test: "order-detail" });
  const root = el("section", {}, list, detailBox);

  function orderText(o: Order): string {
    return `#${o.id} · ${o.items} items · ${usd(o.total)} · ${o.status}`;
  }

  function renderList(): void {
    if (listError !== null) {
      list.textContent = `orders error: ${listError}`;
    } else if (orders === null) {
      list.textContent = "loading orders";
    } else {
      const shown = orders;
      list.replaceChildren(
        el(
          "ul",
          {},
          ...shown.map(o => {
            const row = el("li", { test: "order", click: () => select(o.id) }, orderText(o));
            row.setAttribute("aria-selected", String(o.id === selected));
            return row;
          }),
        ),
      );
    }
  }

  function renderDetail(): void {
    const order = selected === null || orders === null ? undefined : orders.find(o => o.id === selected);
    if (order === undefined) {
      detailBox.textContent = "select an order";
      return;
    }
    const children: HTMLElement[] = [el("p", {}, `order #${order.id} · ${order.status}`)];
    if (order.status === "placed") children.push(el("button", { test: "cancel", click: cancel }, "cancel"));
    if (detail.state === "loading") {
      children.push(el("p", {}, "loading order"));
    } else if (detail.state === "error") {
      children.push(el("p", {}, `order error: ${detail.message}`));
    } else {
      const lines = detail.lines;
      children.push(
        el("ul", {}, ...lines.map(l => el("li", { test: "order-line" }, `${l.name} × ${l.qty}`))),
        el("button", { test: "reorder", disabled: store.locked, click: reorderSelected }, "reorder"),
      );
    }
    if (cancelError !== null) children.push(el("p", {}, cancelError));
    if (reorderError !== null) children.push(el("p", {}, reorderError));
    detailBox.replaceChildren(...children);
  }

  function renderAll(): void {
    renderList();
    renderDetail();
  }

  function select(id: number): void {
    if (id === selected && detail.state !== "error") return;
    selected = id;
    detail = { state: "loading" };
    cancelError = null;
    reorderError = null;
    const request = ++detailRequest;
    renderAll();
    fetchOrder(id).then(
      o => {
        if (!alive || request !== detailRequest) return;
        detail = { state: "ready", lines: o.lines };
        renderAll();
      },
      e => {
        if (!alive || request !== detailRequest) return;
        detail = { state: "error", message: errorText(e) };
        renderAll();
      },
    );
  }

  function cancel(): void {
    const order = orders?.find(o => o.id === selected);
    if (order === undefined || order.status !== "placed") return;
    const id = order.id;
    order.status = "cancelled";
    cancelError = null;
    renderAll();
    cancelOrder(id).then(
      () => {
        // accepted: it stays cancelled
      },
      e => {
        order.status = "placed";
        if (!alive) return;
        if (selected === id) cancelError = `cancel error: ${errorText(e)}`;
        renderAll();
      },
    );
  }

  function reorderSelected(): void {
    if (detail.state !== "ready" || selected === null) return;
    const id = selected;
    const lines = detail.lines;
    reorderError = null;
    renderAll();
    store.reorder(id, lines).then(err => {
      if (!alive || err === null || selected !== id) return;
      reorderError = `reorder error: ${err}`;
      renderAll();
    });
  }

  const off = store.subscribe(renderDetail);
  renderAll();
  fetchOrders().then(
    res => {
      if (!alive) return;
      orders = res;
      renderAll();
    },
    e => {
      if (!alive) return;
      listError = errorText(e);
      renderAll();
    },
  );

  return {
    el: root,
    destroy() {
      alive = false;
      off();
    },
  };
}
