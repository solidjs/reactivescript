import { fetchOrder, fetchOrders } from "./api.js";
import type { Line, Order } from "./api.js";
import { button, el, keyedRows, messageOf, setChildren, setText, usd } from "./dom.js";
import type { Page } from "./page.js";
import { ErrorSlot, tick } from "./store.js";
import type { Store } from "./store.js";

type Loaded<T> = { state: "loading" } | { state: "failed"; message: string } | { state: "ready"; value: T };

/** The order selected on the open orders page, and its errors. Lives in the app, as answers can outlast a page. */
export class Selection {
  id: number | null = null;
  readonly cancelError = new ErrorSlot();
  readonly reorderError = new ErrorSlot();

  select(id: number | null): void {
    this.id = id;
    this.cancelError.clear();
    this.reorderError.clear();
  }

  /** What to do with the answers to an action made now on order `id`, whose own error is `slot`. */
  action(id: number, slot: ErrorSlot): [accepted: () => void, declined: (message: string) => void] {
    const madeAt = tick();
    const answered = () => { this.cancelError.answered(madeAt); this.reorderError.answered(madeAt); };
    return [answered, message => { answered(); if (this.id === id) slot.show(message); }];
  }
}

export function ordersPage(store: Store, selection: Selection): Page {
  let list: Loaded<Order[]> = { state: "loading" };
  let lines: Loaded<Line[]> = { state: "loading" };
  let open = true;
  let request = 0; // only the latest selection's lines count

  const listStatus = el("p");
  const rowsBox = el("ul");
  const orders = el("div", { testid: "orders" });

  const title = el("p");
  const linesStatus = el("p");
  const linesBox = el("ul");
  const cancel = button("cancel", "cancel", () => {
    const { id } = selection;
    if (id !== null) store.cancelOrder(id, ...selection.action(id, selection.cancelError));
  });
  const reorder = button("reorder", "reorder", () => {
    const { id } = selection;
    if (id !== null && lines.state === "ready") store.reorder(id, lines.value, ...selection.action(id, selection.reorderError));
  });
  const cancelError = el("p", { role: "alert" });
  const reorderError = el("p", { role: "alert" });
  const detail = el("div", { testid: "order-detail" });
  const node = el("section", {}, orders, detail);

  const statusOf = (o: Order): Order["status"] => (store.isCancelled(o.id) ? "cancelled" : o.status);

  const rows = keyedRows(
    (o: Order) => o.id,
    o => {
      const text = button("order", "", () => select(o.id));
      return { text, node: el("li", {}, text) };
    },
    (row, o) => {
      setText(row.text, `#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o)}`);
      row.text.setAttribute("aria-pressed", String(o.id === selection.id));
    },
  );

  function select(id: number): void {
    if (id === selection.id) {
      if (lines.state !== "failed") return; // already selected; clicking again retries lines that failed
    } else {
      selection.select(id);
    }
    const mine = ++request;
    lines = { state: "loading" };
    render();
    fetchOrder(id).then(
      order => { if (mine === request) { lines = { state: "ready", value: order.lines }; render(); } },
      e => { if (mine === request) { lines = { state: "failed", message: messageOf(e) }; render(); } },
    );
  }

  function renderDetail(order: Order | undefined): void {
    if (!order) {
      setText(title, "select an order");
      setChildren(detail, [title]);
      return;
    }
    const status = statusOf(order);
    setText(title, `order #${order.id} · ${status}`);
    if (lines.state === "ready") {
      setChildren(linesBox, lines.value.map(l => el("li", { testid: "order-line", text: `${l.name} × ${l.qty}` })));
    } else {
      setText(linesStatus, lines.state === "loading" ? "loading order" : `order error: ${lines.message}`);
    }
    reorder.disabled = !store.canChange;
    setText(cancelError, `cancel error: ${selection.cancelError.message}`);
    setText(reorderError, `reorder error: ${selection.reorderError.message}`);
    setChildren(detail, [
      title,
      lines.state === "ready" ? linesBox : linesStatus,
      status === "placed" && cancel,
      lines.state === "ready" && reorder,
      selection.cancelError.message !== null && cancelError,
      selection.reorderError.message !== null && reorderError,
    ]);
  }

  function render(): void {
    if (list.state === "ready") {
      setChildren(rowsBox, rows(list.value));
      setChildren(orders, [rowsBox]);
      renderDetail(list.value.find(o => o.id === selection.id));
    } else {
      setText(listStatus, list.state === "loading" ? "loading orders" : `orders error: ${list.message}`);
      setChildren(orders, [listStatus]);
      renderDetail(undefined);
    }
  }

  selection.select(null);
  fetchOrders().then(
    value => { if (open) { list = { state: "ready", value }; render(); } },
    e => { if (open) { list = { state: "failed", message: messageOf(e) }; render(); } },
  );
  return { node, render, dispose() { open = false; request++; selection.select(null); } };
}
