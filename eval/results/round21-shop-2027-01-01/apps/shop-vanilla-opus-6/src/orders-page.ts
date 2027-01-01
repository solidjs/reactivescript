import { cancelOrder, fetchOrder, fetchOrders } from "./api.js";
import type { Line, Order } from "./api.js";
import type { CartStore } from "./cart";
import { announced, button, el, keyedList, messageOf, setChildren, setText, usd } from "./dom";
import { Errors, now } from "./errors";
import type { Page } from "./main";

/**
 * Cancels and reorders outlive the page they were clicked on, so they belong to the app: an answer goes to whichever
 * orders page is open when it lands, and a list asked before a cancel was handled still shows it cancelled.
 */
export class OrderActions {
  page: OrdersPage | null = null;
  private cancelled = new Set<number>(); // in the air or accepted

  constructor(private readonly cart: CartStore, private readonly changed: () => void) {}

  statusOf(order: Order): Order["status"] { return this.cancelled.has(order.id) ? "cancelled" : order.status; }

  cancel(id: number): void {
    const madeAt = now();
    this.cancelled.add(id);
    cancelOrder(id).then(
      () => this.page?.errors.accepted(madeAt),
      e => {
        this.cancelled.delete(id);
        this.declined(id, madeAt, "cancel", messageOf(e));
      },
    ).then(this.changed);
    this.changed();
  }

  reorder(id: number, lines: Line[]): void {
    const madeAt = now();
    this.cart.reorder(id, lines,
      () => this.page?.errors.accepted(madeAt),
      message => this.declined(id, madeAt, "reorder", message));
  }

  private declined(id: number, madeAt: number, kind: "cancel" | "reorder", message: string): void {
    // an error never shows beside another order
    if (this.page?.selectedId() === id) this.page.errors.declined(madeAt, `${kind} error: ${message}`, kind);
  }
}

export type OrdersPage = Page & {
  errors: Errors;
  selectedId(): number | null;
  /** ask for the list again, keeping the one on screen meanwhile */
  refresh(): void;
};

type Detail = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; lines: Line[] };

export function ordersPage(cart: CartStore, actions: OrderActions, changed: () => void): OrdersPage {
  const errors = new Errors();
  let orders: Order[] | null = null;
  let listError: string | null = null;
  let request = 0;
  let selected: Order | null = null;
  let detail: Detail = { state: "loading" };

  const load = () => {
    const mine = ++request;
    fetchOrders().then(
      list => {
        if (mine !== request) return;
        orders = list;
        listError = null;
        selected = list.find(o => o.id === selected?.id) ?? selected;
        changed();
      },
      e => {
        if (mine !== request || orders) return; // a failed refresh keeps the list it had
        listError = messageOf(e);
        changed();
      },
    );
  };

  const select = (order: Order) => {
    if (order.id === selected?.id) {
      if (detail.state !== "error") return;
    } else errors.clear();
    selected = order;
    const mine: Detail = { state: "loading" };
    detail = mine;
    const settle = (next: Detail) => { if (detail === mine) { detail = next; changed(); } };
    fetchOrder(order.id).then(
      o => settle({ state: "ready", lines: o.lines }),
      e => settle({ state: "error", message: messageOf(e) }),
    );
    changed();
  };

  const listStatus = el("p");
  const rows = keyedList<Order>(o => o.id, first => {
    let order = first;
    const node = el("li");
    const row = button("order", "", () => select(order));
    node.append(row);
    return {
      node,
      update(o) {
        order = o;
        setText(row, `#${o.id} · ${o.items} items · ${usd(o.total)} · ${actions.statusOf(o)}`);
        row.setAttribute("aria-pressed", String(o.id === selected?.id));
      },
    };
  });
  const list = el("div", "orders");

  const detailNode = el("div", "order-detail");
  const prompt = el("p", "", "select an order");
  const heading = el("p");
  const detailStatus = el("p");
  const lineList = el("ul");
  let linesShown: Line[] | null = null;
  const cancel = button("cancel", "cancel", () => { if (selected) actions.cancel(selected.id); });
  const reorder = button("reorder", "reorder", () => {
    if (selected && detail.state === "ready") actions.reorder(selected.id, detail.lines);
  });
  const cancelError = announced("", "alert");
  const reorderError = announced("", "alert");

  const renderDetail = () => {
    if (!selected) return setChildren(detailNode, [prompt]);
    const status = actions.statusOf(selected);
    setText(heading, `order #${selected.id} · ${status}`);
    if (detail.state === "ready") {
      if (linesShown !== detail.lines) {
        linesShown = detail.lines;
        lineList.replaceChildren(...detail.lines.map(l => el("li", "order-line", `${l.name} × ${l.qty}`)));
      }
    } else setText(detailStatus, detail.state === "loading" ? "loading order" : `order error: ${detail.message}`);
    reorder.disabled = !cart.open;
    const cancelText = errors.text("cancel");
    const reorderText = errors.text("reorder");
    setChildren(detailNode, [
      heading,
      detail.state === "ready" ? lineList : detailStatus,
      status === "placed" && cancel,
      detail.state === "ready" && reorder,
      cancelText !== null && setText(cancelError, cancelText),
      reorderText !== null && setText(reorderError, reorderText),
    ]);
  };

  const node = el("section");
  node.append(list, detailNode);
  load();
  return {
    node,
    errors,
    selectedId: () => selected?.id ?? null,
    refresh: load,
    render() {
      if (orders) {
        rows.update(orders);
        setChildren(list, [rows.node]);
      } else {
        setText(listStatus, listError === null ? "loading orders" : `orders error: ${listError}`);
        setChildren(list, [listStatus]);
      }
      renderDetail();
    },
  };
}
