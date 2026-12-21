import type { QueryClient } from "@tanstack/react-query";
import { assign, closeIssue, renameIssue } from "./api.js";
import type { Issue, IssueDetail } from "./api.js";
import { insertAt } from "./util";

const OPEN_LIST = ["issues", "open"] as const;

/** The cached row for issue `id`, from whichever issue list holds it. */
function findRow(qc: QueryClient, id: number): Issue | undefined {
  for (const [, list] of qc.getQueriesData<Issue[]>({ queryKey: ["issues"] })) {
    const row = list?.find(issue => issue.id === id);
    if (row) return row;
  }
  return undefined;
}

/** Changes issue `id`'s row in every cached issue list. */
function changeRow(qc: QueryClient, id: number, change: (issue: Issue) => Issue): void {
  qc.setQueriesData<Issue[]>({ queryKey: ["issues"] }, list =>
    list?.map(issue => (issue.id === id ? change(issue) : issue)),
  );
}

/** Shows title `title` for issue `id` in the rows and in its cached detail. */
function showTitle(qc: QueryClient, id: number, title: string): void {
  changeRow(qc, id, issue => ({ ...issue, title }));
  qc.setQueryData<IssueDetail | null>(["issue", id], detail => (detail ? { ...detail, title } : detail));
}

/**
 * Assigns issue `id` to `user`. The new assignee shows at once; if the server
 * declines, the assignee the issue had before comes back and the error is thrown.
 */
export async function assignIssue(qc: QueryClient, id: number, user: string): Promise<void> {
  const before = findRow(qc, id)?.assignee;
  changeRow(qc, id, issue => ({ ...issue, assignee: user }));
  try {
    const saved = await assign(id, user);
    changeRow(qc, id, issue => ({ ...issue, assignee: saved.assignee }));
  } catch (error) {
    if (before !== undefined) changeRow(qc, id, issue => ({ ...issue, assignee: before }));
    throw error;
  }
}

/**
 * Renames issue `id` to `title`. The new title shows at once in the rows and the
 * detail heading; if the server declines, the title it had before comes back.
 */
export async function renameTo(qc: QueryClient, id: number, title: string): Promise<void> {
  const detail = qc.getQueryData<IssueDetail | null>(["issue", id]);
  const before = detail?.title ?? findRow(qc, id)?.title;
  showTitle(qc, id, title);
  try {
    const saved = await renameIssue(id, title);
    showTitle(qc, id, saved.title);
  } catch (error) {
    if (before !== undefined) showTitle(qc, id, before);
    throw error;
  }
}

/**
 * Closes issue `id`. Its row leaves the cached open list at once and the open
 * count drops by one; if the server declines, the row goes back to where it was
 * and the count with it. The detail, if it is showing the issue, keeps showing it.
 */
export async function closeOpenIssue(
  qc: QueryClient,
  id: number,
  adjustOpenCount: (delta: number) => void,
): Promise<void> {
  const open = qc.getQueryData<Issue[]>(OPEN_LIST);
  const index = open ? open.findIndex(issue => issue.id === id) : -1;
  const row = open && index >= 0 ? open[index] : undefined;
  if (row) {
    qc.setQueryData<Issue[]>(OPEN_LIST, list => list?.filter(issue => issue.id !== id));
    adjustOpenCount(-1);
  }
  try {
    await closeIssue(id);
  } catch (error) {
    if (row) {
      qc.setQueryData<Issue[]>(OPEN_LIST, list =>
        list && !list.some(issue => issue.id === id) ? insertAt(list, index, row) : list,
      );
      adjustOpenCount(1);
    }
    throw error;
  }
}
