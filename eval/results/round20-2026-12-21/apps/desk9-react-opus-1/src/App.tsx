import { useState } from "react";
import { IssuesPage } from "./IssuesPage";
import { HelpPage, type HelpInit } from "./HelpPage";
import { SettingsPage } from "./SettingsPage";
import { css } from "./styles";

type Page = "issues" | "help" | "settings";
type Nav = { page: Page; seq: number; helpInit: HelpInit | null };

export default function App() {
  const [nav, setNav] = useState<Nav>({ page: "issues", seq: 0, helpInit: null });
  const [openCount, setOpenCount] = useState<number | null>(null);

  const go = (page: Page) => {
    if (page === nav.page) return;
    setNav(n => ({ page, seq: n.seq + 1, helpInit: null }));
  };
  const openHelp = (helpInit: HelpInit) => setNav(n => ({ page: "help", seq: n.seq + 1, helpInit }));

  const tab = (page: Page, label: string) => (
    <button
      data-testid={`tab-${page}`}
      role="tab"
      aria-selected={nav.page === page}
      onClick={() => go(page)}
    >
      {label}
    </button>
  );

  return (
    <div className="app">
      <style>{css}</style>
      <nav role="tablist" className="tabs">
        {tab("issues", openCount === null ? "Issues" : `Issues (${openCount})`)}
        {tab("help", "Help")}
        {tab("settings", "Settings")}
      </nav>
      <main role="tabpanel">
        {nav.page === "issues" ? (
          <IssuesPage key={nav.seq} onCount={setOpenCount} onOpenHelp={openHelp} />
        ) : nav.page === "help" ? (
          <HelpPage key={nav.seq} init={nav.helpInit} />
        ) : (
          <SettingsPage key={nav.seq} />
        )}
      </main>
    </div>
  );
}
