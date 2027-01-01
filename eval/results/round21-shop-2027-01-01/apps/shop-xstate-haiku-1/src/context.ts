import { createContext, useContext } from "react";
import type { ActorRefFrom } from "xstate";
import type { appMachine } from "./machines/app";

/** the app's actor, provided by App to the pages */
export const AppContext = createContext<ActorRefFrom<typeof appMachine> | null>(null);

export function useApp(): ActorRefFrom<typeof appMachine> {
  const app = useContext(AppContext);
  if (app === null) throw new Error("useApp must be used inside App");
  return app;
}
