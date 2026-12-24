// What the briefs leave open since 2026-12-24 (tasks/ux-principles.md), shared by the issue desk's hidden tests. Never
// shown to the agent.
// - Selecting something else, or switching the filter: the app may show the new content's loading text at once, or keep
//   the previous content whole, with the word "loading" beside it, until the new content is ready. A hold with no sign
//   fails.
// - An old error may stay until the next write of its kind is answered. Once that write is accepted, it is gone.
const REST = {
  1: { title: "Login fails", detail: { id: 1, title: "Login fails", body: "on Safari only" }, comments: [], labels: [], related: [{ id: 11, name: "signing in" }] },
  3: { title: "Crash on save", detail: { id: 3, title: "Crash on save", body: "stack trace attached" }, comments: [{ author: "dana", text: "seen it too" }], labels: ["bug", "ui"], related: [{ id: 7, name: "saving files" }, { id: 8, name: "crash reports" }, { id: 9, name: "autosave" }, { id: 10, name: "backups" }] },
};
const ISSUES = [{ id: 1, title: "Login fails", assignee: null }, { id: 3, title: "Crash on save", assignee: null }, { id: 4, title: "Typo in footer", assignee: "dana" }];

/** after a switch: true when `id` keeps the `previous` content with a loading sign, false when it has moved on; a hold without the sign fails */
export async function held(app, id, ...previous) {
  const t = await app.text(id) ?? "";
  if (!previous.every(p => t.includes(p))) return false;
  // a section still loading its own part is no sign that something else was asked for
  if (!/loading/.test(t.replace(/loading (comments|labels)/g, ""))) throw new Error(`[${id}] still shows the previous content and nothing says that the new one is loading: "${t}"`);
  return true;
}
/** land what issue `id` asked: its detail, and the parts the detail may wait for if it is kept back until they are ready */
export async function ready(app, id) {
  const r = REST[id];
  await app.landIfAsked(`fetchIssue:${id}`, r.detail);
  for (let i = 0; i < 3 && !(await app.text("detail") ?? "").includes(`#${id} ${r.title}`); i++) {
    await app.landIfAsked(`fetchComments:${id}`, r.comments);
    await app.landIfAsked(`fetchLabels:${id}`, r.labels);
    await app.landIfAsked(`search:${r.title}`, r.related);
    await app.landIfAsked(`fetchIssue:${id}`, r.detail);
  }
}
/** select issue 1 while issue 3's detail shows `error`: the error may stay with issue 3's detail, never beside issue 1 */
export async function selectingClears(app, error) {
  const parts = async () => JSON.stringify([await app.items("comment"), await app.items("label"), await app.items("related-hit")]);
  const before = await parts();
  await app.clickText("issue", "#1 ");
  if (!(await held(app, "detail", "#3 Crash on save"))) await app.notSee("detail", error);
  else if (await parts() !== before) throw new Error(`the detail still shows issue 3, but not whole: its comments, labels and related help were ${before}, now ${await parts()}`);
  await ready(app, 1);
  await app.see("detail", "#1 Login fails");
  await app.notSee("detail", error);
}
/** the server accepts the write `key`, and answers what the app asks again; `after` is what the server then holds */
export async function accepted(app, key, value, { issue = {}, closed = false, comments = REST[3].comments, labels = REST[3].labels } = {}, id = 3) {
  await app.land(key, value);
  const title = issue.title ?? REST[id].title;
  for (let i = 0; i < 3; i++) {
    await app.landIfAsked("fetchIssues:open", ISSUES.filter(x => !closed || x.id !== id).map(x => x.id === id ? { ...x, ...issue } : x));
    await app.landIfAsked("fetchIssue:3", { ...REST[3].detail, ...(id === 3 ? { title } : {}) });
    await app.landIfAsked("fetchComments:3", comments);
    await app.landIfAsked("fetchLabels:3", labels);
    await app.landIfAsked(`search:${id === 3 ? title : REST[3].title}`, REST[3].related);
  }
}
