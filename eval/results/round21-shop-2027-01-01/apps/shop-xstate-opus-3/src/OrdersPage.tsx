import { useSelector } from "@xstate/react";
import { type CancellationsRef, isCancelled } from "./cancellationsMachine";
import { type CartRef, cartView } from "./cartMachine";
import { usd } from "./format";
import type { OrdersRef } from "./ordersMachine";

type Props = { orders: OrdersRef; cart: CartRef; cancellations: CancellationsRef };

export function OrdersPage({ orders, cart, cancellations }: Props) {
  const page = useSelector(orders, s => s);
  const cancels = useSelector(cancellations, s => s);
  const { editable } = cartView(useSelector(cart, s => s));
  const { selectedId, lines, listError, detailError, cancelError, reorderError } = page.context;
  const shown = page.context.orders.map(o => (isCancelled(cancels, o.id) ? { ...o, status: "cancelled" as const } : o));
  const selected = shown.find(o => o.id === selectedId);

  return (
    <section>
      <div data-testid="orders" aria-busy={page.matches({ list: "loading" })}>
        {page.matches({ list: "loading" }) && <p>loading orders</p>}
        {page.matches({ list: "failed" }) && <p role="alert">orders error: {listError}</p>}
        {page.matches({ list: "ready" }) && (
          <ul>
            {shown.map(({ id, items, total, status }) => (
              <li key={id}>
                <button type="button" data-testid="order" aria-pressed={id === selectedId}
                  onClick={() => orders.send({ type: "select", id })}>
                  {`#${id} · ${items} items · ${usd(total)} · ${status}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div data-testid="order-detail" aria-busy={page.matches({ detail: "loading" })}>
        {!selected && <p>select an order</p>}
        {selected && (
          <>
            <h2>{`order #${selected.id}`}</h2>
            <p>{selected.status}</p>
            {page.matches({ detail: "loading" }) && <p>loading order</p>}
            {page.matches({ detail: "failed" }) && <p role="alert">order error: {detailError}</p>}
            {page.matches({ detail: "ready" }) && (
              <>
                <ul>
                  {lines.map(l => <li key={l.sku} data-testid="order-line">{`${l.name} × ${l.qty}`}</li>)}
                </ul>
                <button type="button" data-testid="reorder" disabled={!editable}
                  onClick={() => orders.send({ type: "reorder" })}>
                  reorder
                </button>
              </>
            )}
            {selected.status === "placed" && (
              <button type="button" data-testid="cancel" onClick={() => orders.send({ type: "cancel" })}>cancel</button>
            )}
            {cancelError && <p role="alert">cancel error: {cancelError.message}</p>}
            {reorderError && <p role="alert">reorder error: {reorderError.message}</p>}
          </>
        )}
      </div>
    </section>
  );
}
