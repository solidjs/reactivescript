let lastId = 0;

/** A new id for a request or a pending row; unique within this page session. */
export const newId = (): string => `op-${++lastId}`;
