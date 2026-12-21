import {
  addComment,
  addLabel,
  assign,
  closeIssue,
  fetchComments,
  fetchIssue,
  fetchIssues,
  fetchLabels,
  removeLabel,
  renameIssue,
  search,
} from "./api.js";
import type { Hit, Issue, IssueDetail } from "./api.js";
import { button, errorMessage, node, textInput } from "./dom.js";
import type { Page, Shell } from "./shell.js";

type Filter = "open" | "closed";
type Load = { kind: "loading" } | { kind: "ok" } | { kind: "error"; message: string };
type DetailState =
  | { kind: "loading" }
  | { kind: "ok"; issue: IssueDetail }
  | { kind: "notfound" }
  | { kind: "error"; message: string };

interface CommentRow {
  readonly author: string;
  readonly text: string;
  pending: boolean;
}

interface Errors {
  assign: string;
  rename: string;
  close: string;
  post: string;
  label: string;
}

interface DetailDom {
  status: HTMLElement;
  head: HTMLElement;
  body: HTMLElement;
  assign: HTMLButtonElement;
  assignError: HTMLElement;
  titleInput: HTMLInputElement;
  renameError: HTMLElement;
  closeError: HTMLElement;
  commentsBox: HTMLElement;
  commentInput: HTMLInputElement;
  postError: HTMLElement;
  labelsBox: HTMLElement;
  labelInput: HTMLInputElement;
  labelError: HTMLElement;
  relatedBox: HTMLElement;
}

const FILTERS: readonly Filter[] = ["open", "closed"];
const RELATED_SHOWN = 3;

function noErrors(): Errors {
  return { assign: "", rename: "", close: "", post: "", label: "" };
}

export function createIssuesPage(shell: Shell): Page {
  return new IssuesPage(shell);
}

class IssuesPage implements Page {
  readonly root: HTMLElement;

  private alive = true;
  private readonly shell: Shell;
  private readonly userInput: HTMLInputElement;
  private readonly filterButtons = new Map<Filter, HTMLButtonElement>();
  private readonly listBox: HTMLElement;
  private readonly rowErrorBox: HTMLElement;
  private readonly detailBox: HTMLElement;

  // The issues list.
  private filter: Filter = "open";
  private listLoad: Load = { kind: "loading" };
  private listToken = 0;
  private items: Issue[] = [];
  /** Ids closed (or being closed) on this page: hidden from the open list. */
  private readonly closing = new Set<number>();
  private rowErrorText = "";

  // The selected issue. Everything here belongs to one selection, identified by `gen`.
  private selected: number | null = null;
  private gen = 0;
  private dom: DetailDom | null = null;
  private detail: DetailState = { kind: "loading" };
  private relatedStarted = false;
  private comments: CommentRow[] = [];
  private commentsLoad: Load = { kind: "loading" };
  private labels: string[] = [];
  private labelsLoad: Load = { kind: "loading" };
  private hits: Hit[] = [];
  private relatedLoad: Load = { kind: "loading" };
  private errors: Errors = noErrors();

  constructor(shell: Shell) {
    this.shell = shell;
    this.root = node("section");

    const userLabel = node("label", { text: "Current user " });
    this.userInput = textInput("user", "Current user", "guest");
    userLabel.append(this.userInput);

    const filters = node("div");
    for (const filter of FILTERS) {
      const label = filter === "open" ? "Open" : "Closed";
      const element = button(`filter-${filter}`, label, () => this.setFilter(filter));
      this.filterButtons.set(filter, element);
      filters.append(element);
    }

    this.listBox = node("div", { testid: "list" });
    this.rowErrorBox = node("p", { testid: "row-error" });
    this.detailBox = node("section", { testid: "detail", text: "select an issue" });

    this.root.append(userLabel, filters, this.listBox, this.rowErrorBox, this.detailBox);
    this.userInput.addEventListener("input", () => this.renderAll());

    this.syncFilterButtons();
    this.renderAll();
    void this.loadList();
  }

  dispose(): void {
    this.alive = false;
  }

  // ---- list ------------------------------------------------------------

  private setFilter(filter: Filter): void {
    if (filter === this.filter && this.listLoad.kind !== "error") return;
    this.filter = filter;
    this.syncFilterButtons();
    void this.loadList();
  }

  private syncFilterButtons(): void {
    for (const [filter, element] of this.filterButtons) {
      element.setAttribute("aria-pressed", String(filter === this.filter));
    }
  }

  private async loadList(): Promise<void> {
    const token = ++this.listToken;
    const filter = this.filter;
    this.listLoad = { kind: "loading" };
    this.renderAll();
    try {
      const items = await fetchIssues(filter);
      if (!this.alive || token !== this.listToken) return;
      this.items = items;
      this.listLoad = { kind: "ok" };
    } catch (error) {
      if (!this.alive || token !== this.listToken) return;
      this.listLoad = { kind: "error", message: errorMessage(error) };
    }
    this.publishCount();
    this.renderAll();
  }

  private visibleIssues(): Issue[] {
    return this.filter === "open" ? this.items.filter((issue) => !this.closing.has(issue.id)) : this.items;
  }

  /** The open-issue count follows the open rows, while the open list is the one shown. */
  private publishCount(): void {
    if (this.filter === "open" && this.listLoad.kind === "ok") {
      this.shell.setOpenCount(this.visibleIssues().length);
    }
  }

  private renderList(): void {
    const kids: Node[] = [];
    if (this.listLoad.kind === "loading") {
      kids.push(node("p", { text: `loading ${this.filter} issues` }));
    } else if (this.listLoad.kind === "error") {
      kids.push(node("p", { text: `list error: ${this.listLoad.message}` }));
    } else {
      const ul = node("ul");
      for (const issue of this.visibleIssues()) {
        ul.append(this.rowElement(issue));
      }
      kids.push(ul);
    }
    this.listBox.replaceChildren(...kids);
    this.rowErrorBox.textContent = this.rowErrorText;
  }

  private rowElement(issue: Issue): HTMLLIElement {
    const li = node("li");
    const open = node("button", {
      testid: "issue",
      text: `#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`,
    });
    open.type = "button";
    open.addEventListener("click", () => this.select(issue.id));
    li.append(open, button("row-assign", `assign to ${this.userInput.value}`, () => void this.assignRow(issue.id)));
    if (this.filter === "open") {
      li.append(button("row-close", "close", () => void this.closeRow(issue.id)));
    }
    return li;
  }

  // ---- shared issue changes (optimistic, with rollback) ------------------

  private assigneeOf(id: number): string | null | undefined {
    return this.items.find((issue) => issue.id === id)?.assignee;
  }

  private setAssignee(id: number, assignee: string | null): void {
    for (const issue of this.items) {
      if (issue.id === id) issue.assignee = assignee;
    }
  }

  /** Shows the assignment at once; returns the server's message when it declines, else null. */
  private async assignIssue(id: number, user: string): Promise<string | null> {
    const before = this.assigneeOf(id);
    this.setAssignee(id, user);
    this.renderList();
    try {
      await assign(id, user);
      return null;
    } catch (error) {
      if (before !== undefined) this.setAssignee(id, before);
      this.renderList();
      return errorMessage(error);
    }
  }

  private titleOf(id: number): string | undefined {
    if (this.detail.kind === "ok" && this.detail.issue.id === id) return this.detail.issue.title;
    return this.items.find((issue) => issue.id === id)?.title;
  }

  private setTitle(id: number, title: string): void {
    for (const issue of this.items) {
      if (issue.id === id) issue.title = title;
    }
    if (this.detail.kind === "ok" && this.detail.issue.id === id) {
      this.detail.issue.title = title;
    }
  }

  /** Hides the row at once; returns the server's message when it declines, else null. */
  private async closeById(id: number): Promise<string | null> {
    this.closing.add(id);
    this.publishCount();
    this.renderList();
    try {
      await closeIssue(id);
      return null;
    } catch (error) {
      this.closing.delete(id);
      if (this.alive) {
        this.publishCount();
        this.renderList();
      }
      return errorMessage(error);
    }
  }

  private async assignRow(id: number): Promise<void> {
    const user = this.userInput.value;
    if (user.trim() === "") return;
    this.rowErrorText = "";
    const failure = await this.assignIssue(id, user);
    if (failure !== null) {
      this.rowErrorText = `row error: ${failure}`;
    }
    if (this.alive) this.renderList();
  }

  private async closeRow(id: number): Promise<void> {
    this.rowErrorText = "";
    const failure = await this.closeById(id);
    if (failure !== null) {
      this.rowErrorText = `row error: ${failure}`;
    }
    if (this.alive) this.renderList();
  }

  // ---- selection and detail --------------------------------------------

  private current(gen: number): boolean {
    return this.alive && gen === this.gen;
  }

  private select(id: number): void {
    if (id === this.selected) return;
    this.gen += 1;
    const gen = this.gen;
    this.selected = id;
    this.dom = this.buildDetail();
    this.detail = { kind: "loading" };
    this.relatedStarted = false;
    this.comments = [];
    this.commentsLoad = { kind: "loading" };
    this.labels = [];
    this.labelsLoad = { kind: "loading" };
    this.hits = [];
    this.relatedLoad = { kind: "loading" };
    this.errors = noErrors();
    void this.loadDetail(id, gen);
    void this.loadComments(id, gen);
    void this.loadLabels(id, gen);
  }

  /** Builds the detail's controls once per selection; the inputs keep what the user types. */
  private buildDetail(): DetailDom {
    const status = node("p");
    const head = node("h2");
    const body = node("p");
    const retry = button("retry", "retry", () => this.retry());

    const assignButton = button("assign", "assign", () => void this.assignSelected());
    const assignError = node("p");

    const titleInput = textInput("title-input", "New title");
    const rename = button("rename", "rename", () => void this.renameSelected());
    const renameError = node("p");

    const close = button("close", "close", () => void this.closeSelected());
    const closeError = node("p");

    const commentsBox = node("div", { testid: "comments" });
    const commentInput = textInput("comment-input", "Comment");
    const post = button("post", "post", () => this.postComment());
    const postError = node("p");

    const labelsBox = node("div", { testid: "labels" });
    const labelInput = textInput("label-input", "Label");
    const addLabelButton = button("add-label", "add label", () => this.addLabelSelected());
    const labelError = node("p");

    const relatedBox = node("div", { testid: "related" });

    this.detailBox.replaceChildren(
      status,
      head,
      body,
      retry,
      assignButton,
      assignError,
      titleInput,
      rename,
      renameError,
      close,
      closeError,
      commentsBox,
      commentInput,
      post,
      postError,
      labelsBox,
      labelInput,
      addLabelButton,
      labelError,
      relatedBox,
    );

    return {
      status,
      head,
      body,
      assign: assignButton,
      assignError,
      titleInput,
      renameError,
      closeError,
      commentsBox,
      commentInput,
      postError,
      labelsBox,
      labelInput,
      labelError,
      relatedBox,
    };
  }

  private retry(): void {
    if (this.selected === null) return;
    void this.loadDetail(this.selected, this.gen);
  }

  private async loadDetail(id: number, gen: number): Promise<void> {
    this.detail = { kind: "loading" };
    this.renderDetail();
    try {
      const issue = await fetchIssue(id);
      if (!this.current(gen)) return;
      if (issue === null) {
        this.detail = { kind: "notfound" };
      } else {
        this.detail = { kind: "ok", issue };
        if (!this.relatedStarted) {
          this.relatedStarted = true;
          void this.loadRelated(issue.title, gen);
        }
      }
    } catch (error) {
      if (!this.current(gen)) return;
      this.detail = { kind: "error", message: errorMessage(error) };
    }
    this.renderDetail();
  }

  private async loadComments(id: number, gen: number): Promise<void> {
    this.commentsLoad = { kind: "loading" };
    this.renderDetail();
    try {
      const fetched = await fetchComments(id);
      if (!this.current(gen)) return;
      // Posts still sending stay in the list; the server's comments come before them.
      this.comments = [
        ...fetched.map((comment) => ({ author: comment.author, text: comment.text, pending: false })),
        ...this.comments.filter((comment) => comment.pending),
      ];
      this.commentsLoad = { kind: "ok" };
    } catch (error) {
      if (!this.current(gen)) return;
      this.commentsLoad = { kind: "error", message: errorMessage(error) };
    }
    this.renderDetail();
  }

  private async loadLabels(id: number, gen: number): Promise<void> {
    this.labelsLoad = { kind: "loading" };
    this.renderDetail();
    try {
      const fetched = await fetchLabels(id);
      if (!this.current(gen)) return;
      this.labels = [...fetched];
      this.labelsLoad = { kind: "ok" };
    } catch (error) {
      if (!this.current(gen)) return;
      this.labelsLoad = { kind: "error", message: errorMessage(error) };
    }
    this.renderDetail();
  }

  private async loadRelated(title: string, gen: number): Promise<void> {
    this.relatedLoad = { kind: "loading" };
    this.hits = [];
    this.renderDetail();
    try {
      const hits = await search(title);
      if (!this.current(gen)) return;
      this.hits = hits;
      this.relatedLoad = { kind: "ok" };
    } catch (error) {
      if (!this.current(gen)) return;
      this.relatedLoad = { kind: "error", message: errorMessage(error) };
    }
    this.renderDetail();
  }

  private async assignSelected(): Promise<void> {
    const id = this.selected;
    const user = this.userInput.value;
    if (id === null || user.trim() === "") return;
    const gen = this.gen;
    this.errors.assign = "";
    this.renderDetail();
    const failure = await this.assignIssue(id, user);
    if (failure !== null && this.current(gen)) {
      this.errors.assign = `assign error: ${failure}`;
      this.renderDetail();
    }
  }

  private async renameSelected(): Promise<void> {
    const id = this.selected;
    const d = this.dom;
    if (id === null || d === null) return;
    const title = d.titleInput.value.trim();
    if (title === "") return;
    const gen = this.gen;
    const before = this.titleOf(id);
    this.errors.rename = "";
    this.setTitle(id, title);
    this.renderAll();
    try {
      await renameIssue(id, title);
    } catch (error) {
      if (before !== undefined) this.setTitle(id, before);
      if (this.current(gen)) {
        this.errors.rename = `rename error: ${errorMessage(error)}`;
      }
      if (this.alive) this.renderAll();
    }
  }

  private async closeSelected(): Promise<void> {
    const id = this.selected;
    if (id === null) return;
    const gen = this.gen;
    this.errors.close = "";
    this.renderDetail();
    const failure = await this.closeById(id);
    if (failure !== null && this.current(gen)) {
      this.errors.close = `close error: ${failure}`;
      this.renderDetail();
    }
  }

  private postComment(): void {
    const id = this.selected;
    const d = this.dom;
    if (id === null || d === null) return;
    const text = d.commentInput.value.trim();
    const author = this.userInput.value;
    if (text === "" || author.trim() === "") return;
    const gen = this.gen;
    const row: CommentRow = { author, text, pending: true };
    this.comments.push(row);
    this.errors.post = "";
    d.commentInput.value = "";
    this.renderDetail();
    void this.sendComment(id, gen, row);
  }

  private async sendComment(id: number, gen: number, row: CommentRow): Promise<void> {
    try {
      await addComment(id, row.author, row.text);
      row.pending = false;
    } catch (error) {
      if (!this.current(gen)) return;
      this.comments = this.comments.filter((comment) => comment !== row);
      this.errors.post = `post error: ${errorMessage(error)}`;
    }
    if (this.alive) this.renderDetail();
  }

  private addLabelSelected(): void {
    const id = this.selected;
    const d = this.dom;
    if (id === null || d === null) return;
    const label = d.labelInput.value.trim();
    if (label === "" || this.labels.includes(label)) return;
    const gen = this.gen;
    this.labels.push(label);
    d.labelInput.value = "";
    this.errors.label = "";
    this.renderDetail();
    void this.sendAddLabel(id, gen, label);
  }

  private async sendAddLabel(id: number, gen: number, label: string): Promise<void> {
    try {
      await addLabel(id, label);
    } catch (error) {
      if (this.current(gen)) {
        this.labels = this.labels.filter((existing) => existing !== label);
        this.errors.label = `label error: ${errorMessage(error)}`;
      }
    }
    if (this.alive) this.renderDetail();
  }

  private async removeLabelSelected(label: string): Promise<void> {
    const id = this.selected;
    const index = this.labels.indexOf(label);
    if (id === null || index === -1) return;
    const gen = this.gen;
    this.labels.splice(index, 1);
    this.errors.label = "";
    this.renderDetail();
    try {
      await removeLabel(id, label);
    } catch (error) {
      if (this.current(gen)) {
        this.labels.splice(Math.min(index, this.labels.length), 0, label);
        this.errors.label = `label error: ${errorMessage(error)}`;
      }
      if (this.alive) this.renderDetail();
    }
  }

  private openRelated(hit: Hit): void {
    if (this.detail.kind !== "ok") return;
    this.shell.openHelp({ query: this.detail.issue.title, hitId: hit.id });
  }

  // ---- rendering --------------------------------------------------------

  private renderAll(): void {
    this.renderList();
    this.renderDetail();
  }

  private renderDetail(): void {
    const id = this.selected;
    const d = this.dom;
    if (id === null || d === null) return;

    const detail = this.detail;
    if (detail.kind === "loading") {
      d.status.textContent = `loading #${id}`;
      d.head.textContent = "";
      d.body.textContent = "";
    } else if (detail.kind === "notfound") {
      d.status.textContent = `detail error: issue #${id} not found`;
      d.head.textContent = "";
      d.body.textContent = "";
    } else if (detail.kind === "error") {
      d.status.textContent = `detail error: ${detail.message}`;
      d.head.textContent = "";
      d.body.textContent = "";
    } else {
      d.status.textContent = "";
      d.head.textContent = `#${id} ${detail.issue.title}`;
      d.body.textContent = detail.issue.body;
    }

    d.assign.textContent = `assign to ${this.userInput.value}`;
    d.assignError.textContent = this.errors.assign;
    d.renameError.textContent = this.errors.rename;
    d.closeError.textContent = this.errors.close;
    d.postError.textContent = this.errors.post;
    d.labelError.textContent = this.errors.label;

    this.renderComments(d);
    this.renderLabels(d);
    this.renderRelated(d);
  }

  private renderComments(d: DetailDom): void {
    const kids: Node[] = [];
    if (this.commentsLoad.kind === "loading") {
      kids.push(node("p", { text: "loading comments" }));
    } else if (this.commentsLoad.kind === "error") {
      kids.push(node("p", { text: `comments error: ${this.commentsLoad.message}` }));
    }
    const ul = node("ul");
    for (const comment of this.comments) {
      const suffix = comment.pending ? " (sending…)" : "";
      ul.append(node("li", { testid: "comment", text: `${comment.author}: ${comment.text}${suffix}` }));
    }
    kids.push(ul);
    d.commentsBox.replaceChildren(...kids);
  }

  private renderLabels(d: DetailDom): void {
    const kids: Node[] = [];
    if (this.labelsLoad.kind === "loading") {
      kids.push(node("p", { text: "loading labels" }));
    } else if (this.labelsLoad.kind === "error") {
      kids.push(node("p", { text: `labels error: ${this.labelsLoad.message}` }));
    }
    const ul = node("ul");
    for (const label of this.labels) {
      const li = node("li");
      li.append(
        node("span", { testid: "label", text: label }),
        button("remove-label", `remove ${label}`, () => void this.removeLabelSelected(label)),
      );
      ul.append(li);
    }
    kids.push(ul);
    d.labelsBox.replaceChildren(...kids);
  }

  private renderRelated(d: DetailDom): void {
    const kids: Node[] = [];
    if (this.detail.kind === "ok") {
      if (this.relatedLoad.kind === "loading") {
        kids.push(node("p", { text: "finding related help" }));
      } else if (this.relatedLoad.kind === "error") {
        kids.push(node("p", { text: `related help failed: ${this.relatedLoad.message}` }));
      } else if (this.hits.length === 0) {
        kids.push(node("p", { text: "no related help" }));
      } else {
        for (const hit of this.hits.slice(0, RELATED_SHOWN)) {
          kids.push(button("related-hit", hit.name, () => this.openRelated(hit)));
        }
      }
    }
    d.relatedBox.replaceChildren(...kids);
  }
}
