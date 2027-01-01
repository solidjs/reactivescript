import type { ActorRef, Snapshot } from "xstate";

/** The answer to a cancel or a reorder, told to the orders page that asked for it. */
export type ActionAnswered = {
  type: "action.answered";
  action: "cancel" | "reorder";
  orderId: number;
  id: number;
  error: string | null;
};

/** Who asked for a cancel or a reorder, and which of its requests this is. */
export type ActionRequest = Pick<ActionAnswered, "action" | "orderId" | "id"> & {
  replyTo: ActorRef<Snapshot<unknown>, ActionAnswered>;
};
