import { cancelOrder, fetchOrder, fetchOrders } from "./api.js";
import type { Line, Order } from "./api.js";
import type { CartStore } from "./cart";
import { button, el, keyedList, messages, setChildren, setText } from "./dom";
import type { Page } from "./main";
import { ErrorLog, messageOf, tick, usd } from "./util";

type Loaded<T> = { status: "loading" } | { status: "failed"; message: string } | { status: "ready"; value: T };

export function ordersPage(cart: CartStore, changed: () => void): Page {
  let orders: Loaded<Order[]> = { status: "loading" };
  let selected: number | null = null;
  let detail: Loaded<Line[]> = { status: "loading" };
  let listRequest = 0; // only the latest requests' answers count
  let detailRequest = 0;
  const errors = new ErrorLog();
  /**
   * Orders cancelled here, the server's answer in or not. It outlives the page: a list asked before the server handled
   * the cancel still says `placed`.
   */
  const cancelled = new Set<number>();

  const statusOf = (order: Order) => (cancelled.has(order.id) ? "cancelled" : order.status);
  const selectedOrder = () =>
    orders.status === "ready" ? orders.value.find(o => o.id === selected) : undefined;

  function loadList(): void {
    const mine = ++listRequest;
    const answer = (result: Loaded<Order[]>) => {
      if (mine !== listRequest) return;
      orders = result;
      changed();
    };
    orders = { status: "loading" };
    fetchOrders().then(
      value => answer({ status: "ready", value }),
      e => answer({ status: "failed", message: messageOf(e) }),
    );
  }

  function select(id: number): void {
    if (id === selected && detail.status !== "failed") return;
    if (id !== selected) errors.clear();
    selected = id;
    const mine = ++detailRequest;
    const answer = (result: Loaded<Line[]>) => {
      if (mine !== detailRequest) return;
      detail = result;
      changed();
    };
    detail = { status: "loading" };
    changed();
    fetchOrder(id).then(
      order => answer({ status: "ready", value: order.lines }),
      e => answer({ status: "failed", message: messageOf(e) }),
    );
  }

  /** What to do with the answer to a cancel or reorder of `id` made now. An error never shows beside another order. */
  function answerFor(id: number, name: "cancel" | "reorder") {
    const madeAt = tick();
    return {
      accepted: () => errors.answered(madeAt, null),
      declined: (message: string) => {
        if (selected === id) errors.answered(madeAt, `${name} error: ${message}`);
      },
    };
  }

  const cancel = button("cancel", "cancel", () => {
    const order = selectedOrder();
    if (!order || statusOf(order) !== "placed") return;
    const { id } = order;
    const answer = answerFor(id, "cancel");
    cancelled.add(id);
    changed();
    cancelOrder(id).then(
      () => {
        answer.accepted();
        changed();
      },
      e => {
        cancelled.delete(id);
        answer.declined(messageOf(e));
        changed();
      },
    );
  });
  const reorder = button("reorder", "reorder", () => {
    if (selected === null || detail.status !== "ready") return;
    cart.reorder(selected, detail.value, answerFor(selected, "reorder"));
  });

  const listMessage = el("p");
  const list = el("ul");
  const listContainer = el("div", { testid: "orders" });
  const title = el("h3");
  const detailMessage = el("p");
  const lines = el("ul");
  const actions = el("div", { className: "row" });
  const actionErrors = el("div", { className: "error", role: "alert" });
  const detailContainer = el("div", { testid: "order-detail" });
  const node = el("section", {}, [el("h2", { text: "Orders" }), listContainer, detailContainer]);

  const renderList = keyedList<Order>(list, o => o.id, ({ id }) => {
    const row = button("order", "", () => select(id));
    return {
      node: el("li", {}, [row]),
      update(o) {
        setText(row, `#${o.id} · ${o.items} items · ${usd(o.total)} · ${statusOf(o)}`);
        row.setAttribute("aria-pressed", String(o.id === selected));
      },
    };
  });
  const renderLines = keyedList<Line>(lines, l => l.sku, () => {
    const row = el("li", { testid: "order-line" });
    return { node: row, update: l => setText(row, `${l.name} × ${l.qty}`) };
  });

  function renderDetail(): void {
    const order = selectedOrder();
    if (!order) {
      setText(detailMessage, "select an order");
      setChildren(detailContainer, [detailMessage]);
      return;
    }
    const status = statusOf(order);
    setText(title, `order #${order.id} · ${status}`);
    if (detail.status === "ready") renderLines(detail.value);
    else setText(detailMessage, detail.status === "loading" ? "loading order" : `order error: ${detail.message}`);
    reorder.disabled = !cart.canChange;
    setChildren(actions, [status === "placed" && cancel, detail.status === "ready" && reorder]);
    setChildren(detailContainer, [
      title,
      detail.status === "ready" ? lines : detailMessage,
      actions,
      messages(actionErrors, errors.texts),
    ]);
  }

  return {
    node,
    open() {
      selected = null;
      errors.clear();
      loadList();
    },
    close() {
      listRequest++;
      detailRequest++;
      selected = null;
      errors.clear();
    },
    render() {
      if (orders.status === "ready") {
        renderList(orders.value);
        setChildren(listContainer, [list]);
      } else {
        setText(listMessage, orders.status === "loading" ? "loading orders" : `orders error: ${orders.message}`);
        setChildren(listContainer, [listMessage]);
      }
      renderDetail();
    },
  };
}
