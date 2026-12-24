/**
 * @jsxImportSource @solidjs/web
 * @vitest-environment jsdom
 */
import { test, expect } from "vitest";
import { Errored, action, createOptimistic, createOptimisticStore, flush, latest, refresh } from "solid-js";
import { render } from "@solidjs/web";

const tick = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); flush(); } };

test("a guess leaves the screen when its action has ended and a list beside it failed", async () => {
  const waits: Record<string, [(v?: any) => void, (e: Error) => void]> = {};
  const ask = (k: string) => new Promise<any>((land, fail) => { waits[k] = [land, fail]; });
  const land = async (k: string, v?: any) => { waits[k][0](v); await tick(); };
  const fail = async (k: string) => { waits[k][1](new Error("no")); await tick(); };
  let rename: any, close: any;
  const el = document.body.appendChild(document.createElement("div"));
  render(() => {
    const [issues, setIssues] = createOptimisticStore<number[]>(() => ask("issues"), []);
    const [title, setTitle] = createOptimistic("Old");
    close = action(function* () { setIssues(() => []); yield ask("close"); refresh(issues); });
    rename = action(function* () { setTitle("New"); yield ask("rename"); });
    return <Errored fallback="error"><h2>{title()} </h2><i>{latest(() => issues.length)}</i></Errored>;
  }, el);
  await tick(); await land("issues", [1]);
  close(); await tick();
  rename(); await tick();
  await land("close");                    // the list is asked again
  await fail("issues");
  await land("rename");                   // nothing is in flight now, and the title is "Old" again
  expect(el.textContent).toBe("error");      // fails: "New 0"
});
