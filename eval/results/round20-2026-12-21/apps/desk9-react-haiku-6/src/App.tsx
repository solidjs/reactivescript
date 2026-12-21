import { useState } from "react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { HelpPage } from "./HelpPage";
import { IssuesPage } from "./IssuesPage";
import { SettingsPage } from "./SettingsPage";
import type { OpenHelp } from "./util";

type Page = "issues" | "help" | "settings";

// Each page's data is fetched afresh when the page opens: nothing is cached past its page.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Desk />
    </QueryClientProvider>
  );
}

function Desk() {
  const qc = useQueryClient();
  const [page, setPage] = useState<Page>("issues");
  const [helpStart, setHelpStart] = useState<OpenHelp | null>(null);
  // The open-issue count the tab shows; null until the open issues have loaded once.
  const [openCount, setOpenCount] = useState<number | null>(null);

  function go(next: Page, start: OpenHelp | null = null) {
    if (next === page && start === null) return;
    qc.removeQueries();
    setPage(next);
    setHelpStart(start);
  }

  function adjustOpenCount(delta: number) {
    setOpenCount(count => (count === null ? null : count + delta));
  }

  return (
    <main>
      <nav aria-label="Pages">
        <button type="button" data-testid="tab-issues" aria-current={page === "issues"} onClick={() => go("issues")}>
          {openCount === null ? "Issues" : `Issues (${openCount})`}
        </button>
        <button type="button" data-testid="tab-help" aria-current={page === "help"} onClick={() => go("help")}>
          Help
        </button>
        <button
          type="button"
          data-testid="tab-settings"
          aria-current={page === "settings"}
          onClick={() => go("settings")}
        >
          Settings
        </button>
      </nav>

      {page === "issues" && (
        <IssuesPage
          onOpenHelp={help => go("help", help)}
          onOpenCountLoaded={setOpenCount}
          adjustOpenCount={adjustOpenCount}
        />
      )}
      {page === "help" && <HelpPage start={helpStart} />}
      {page === "settings" && <SettingsPage />}
    </main>
  );
}
