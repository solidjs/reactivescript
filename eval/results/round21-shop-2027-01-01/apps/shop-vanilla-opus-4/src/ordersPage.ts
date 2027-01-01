import { cancelOrder, fetchOrder, fetchOrders } from "./api.js";
import type { Line, Order } from "./api.js";
import type { CartStore } from "./cart";
import { alertBox, button, el, keyedRows, messageOf, setChildren, setText, usd } from "./dom";
import type { Page } from "./main";

/**
 * Orders cancelled from here, the answer still awaited included. It outlives the page, so a list that the server read
 * before it handled the cancel still shows the order as cancelled. `onDeclined` is for the page open at that time.
 */
export class Cancellations {
  private readonly ids = new Set<number>();
  onDeclined: (id: number, message: string) => void = () => {};

  statusOf(order: Order): Order["status"] { return this.ids.has(order.id) ? "cancelled" : order.status; }

  async cancel(id: number): Promise<void> {
    this.ids.add(id);
    try {
      await cancelOrder(id);
    } catch (e) {
      this.ids.delete(id);
      this.onDeclined(id, messageOf(e));
    }
  }
}

type List = { state: "loading" } | { state: "failed"; message: string } | { state: "ready"; orders: Order[] };
type Detail = { state: "loading" } | { state: "failed"; message: string } | { state: "ready"; lines: Line[] };

export function ordersPage(cart: CartStore, cancellations: Cancellations): Page {
  let list: List = { state: "loading" };
  let selected: number | null = null;
  let detail: Detail = { state: "loading" };
  let asked = 0;
  let cancelError: string | null = null;
  let reorderError: string | null = null;

  const node = el("section");
  const orders = el("div", "orders");
  const detailBox = el("div", "order-detail");
  node.append(orders, detailBox);

  const listLoading = el("p", undefined, "loading orders");
  const listError = alertBox();
  const ul = el("ul");
  const rows = keyedRows<Order, number>(o => o.id, id => {
    const li = el("li");
    const row = button("order", "", () => void select(id));
    li.append(row);
    return {
      node: li,
      update(o) {
        setText(row, `#${o.id} · ${o.items} items · ${usd(o.total)} · ${cancellations.statusOf(o)}`);
        row.setAttribute("aria-pressed", String(o.id === selected));
      },
    };
  });

  const hint = el("p", undefined, "select an order");
  const heading = el("p");
  const detailLoading = el("p", undefined, "loading order");
  const detailError = alertBox();
  const lines = el("ul");
  const cancel = button("cancel", "cancel", () => {
    if (selected === null) return;
    cancelError = reorderError = null;
    void cancellations.cancel(selected);
    update();
  });
  const reorder = button("reorder", "reorder", () => {
    if (selected === null || detail.state !== "ready") return;
    const id = selected;
    cancelError = reorderError = null;
    cart.reorder(id, detail.lines, message => {
      if (selected === id) reorderError = message; // the cart's own change re-renders the page
    });
    update();
  });
  const cancelFailed = alertBox();
  const reorderFailed = alertBox();

  cancellations.onDeclined = (id, message) => {
    if (selected === id) cancelError = message;
    update();
  };

  async function loadList(): Promise<void> {
    try {
      list = { state: "ready", orders: await fetchOrders() };
    } catch (e) {
      list = { state: "failed", message: messageOf(e) };
    }
    update();
  }

  async function select(id: number): Promise<void> {
    if (id === selected && detail.state !== "failed") return;
    if (id !== selected) cancelError = reorderError = null;
    selected = id;
    detail = { state: "loading" };
    const mine = ++asked;
    update();
    let answer: Detail;
    try {
      answer = { state: "ready", lines: (await fetchOrder(id)).lines };
    } catch (e) {
      answer = { state: "failed", message: messageOf(e) };
    }
    if (mine !== asked) return; // another order was selected meanwhile
    detail = answer;
    if (answer.state === "ready") lines.replaceChildren(...answer.lines.map(l => el("li", "order-line", `${l.name} × ${l.qty}`)));
    update();
  }

  function update(): void {
    if (list.state === "loading") setChildren(orders, [listLoading]);
    else if (list.state === "failed") setChildren(orders, [setText(listError, `orders error: ${list.message}`)]);
    else {
      setChildren(ul, rows(list.orders));
      setChildren(orders, [ul]);
    }

    const order = list.state === "ready" ? list.orders.find(o => o.id === selected) : undefined;
    if (!order) {
      setChildren(detailBox, [hint]);
      return;
    }
    const status = cancellations.statusOf(order);
    reorder.disabled = !cart.editable;
    setChildren(detailBox, [
      setText(heading, `order #${order.id} · ${status}`),
      detail.state === "loading" ? detailLoading
        : detail.state === "failed" ? setText(detailError, `order error: ${detail.message}`)
        : lines,
      status === "placed" ? cancel : null,
      detail.state === "ready" ? reorder : null,
      cancelError === null ? null : setText(cancelFailed, `cancel error: ${cancelError}`),
      reorderError === null ? null : setText(reorderFailed, `reorder error: ${reorderError}`),
    ]);
  }

  update();
  void loadList();
  return { node, update };
}
