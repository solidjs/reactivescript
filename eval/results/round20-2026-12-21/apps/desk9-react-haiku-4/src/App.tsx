import { useReducer } from "react";
import { HelpPage } from "./HelpPage";
import { IssuesPage } from "./IssuesPage";
import { SettingsPage } from "./SettingsPage";
import { initialState, nextToken, reducer, type Page } from "./state";

export default function App() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);

  const openPage = (page: Page, seed: { query: string; id: number } | null = null) =>
    dispatch({ type: "open", page, token: nextToken(), seed });

  const count = state.openCount;

  return (
    <div>
      <nav>
        <button type="button" data-testid="tab-issues" aria-current={state.page === "issues"} onClick={() => openPage("issues")}>
          {count === null ? "Issues" : `Issues (${count})`}
        </button>
        <button type="button" data-testid="tab-help" aria-current={state.page === "help"} onClick={() => openPage("help")}>
          Help
        </button>
        <button type="button" data-testid="tab-settings" aria-current={state.page === "settings"} onClick={() => openPage("settings")}>
          Settings
        </button>
      </nav>

      <main>
        {state.page === "issues" && (
          <IssuesPage
            state={state.issues}
            dispatch={dispatch}
            openRelated={(query, id) => openPage("help", { query, id })}
          />
        )}
        {state.page === "help" && <HelpPage state={state.help} dispatch={dispatch} />}
        {state.page === "settings" && <SettingsPage state={state.settings} dispatch={dispatch} />}
      </main>
    </div>
  );
}
