import { useEffect, type Dispatch } from "react";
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
} from "./api";
import { messageOf, nextToken, type Action, type IssuesState, type Scope } from "./state";

interface Props {
  state: IssuesState;
  dispatch: Dispatch<Action>;
  openRelated: (query: string, id: number) => void;
}

export function IssuesPage({ state: s, dispatch, openRelated }: Props) {
  const { filter, listToken, selected, detailToken, commentsToken, labelsToken, relatedFor } = s;

  useEffect(() => {
    fetchIssues(filter).then(
      issues => dispatch({ type: "listOk", token: listToken, issues }),
      e => dispatch({ type: "listErr", token: listToken, message: messageOf(e) }),
    );
  }, [filter, listToken, dispatch]);

  useEffect(() => {
    if (selected === null) return;
    fetchIssue(selected).then(
      issue => dispatch({ type: "detailOk", token: detailToken, issue }),
      e => dispatch({ type: "detailErr", token: detailToken, message: messageOf(e) }),
    );
  }, [selected, detailToken, dispatch]);

  useEffect(() => {
    if (relatedFor === null) return;
    search(relatedFor.title).then(
      hits => dispatch({ type: "relatedOk", token: relatedFor.token, hits }),
      e => dispatch({ type: "relatedErr", token: relatedFor.token, message: messageOf(e) }),
    );
  }, [relatedFor, dispatch]);

  useEffect(() => {
    if (selected === null) return;
    fetchComments(selected).then(
      comments => dispatch({ type: "commentsOk", token: commentsToken, comments }),
      e => dispatch({ type: "commentsErr", token: commentsToken, message: messageOf(e) }),
    );
  }, [selected, commentsToken, dispatch]);

  useEffect(() => {
    if (selected === null) return;
    fetchLabels(selected).then(
      labels => dispatch({ type: "labelsOk", token: labelsToken, labels }),
      e => dispatch({ type: "labelsErr", token: labelsToken, message: messageOf(e) }),
    );
  }, [selected, labelsToken, dispatch]);

  const user = s.user.trim();
  const rowOf = (id: number) => (s.list.s === "ok" ? s.list.v.find(x => x.id === id) : undefined);

  function setFilter(filter: IssuesState["filter"]) {
    dispatch({ type: "filter", filter, token: nextToken() });
  }

  function select(id: number) {
    dispatch({ type: "select", id, token: nextToken() });
  }

  function retry() {
    dispatch({ type: "retryDetail", token: nextToken() });
  }

  function assignTo(id: number, scope: Scope) {
    if (user === "") return;
    const prev = rowOf(id)?.assignee ?? null;
    const token = nextToken();
    dispatch({ type: "assignStart", id, user, token, scope });
    assign(id, user).then(
      () => undefined,
      e => dispatch({ type: "assignErr", id, prev, token, scope, message: messageOf(e) }),
    );
  }

  function rename(id: number) {
    const title = s.titleInput.trim();
    if (title === "") return;
    const detailTitle = s.detail.s === "ok" && s.detail.v !== null ? s.detail.v.title : null;
    const prev = rowOf(id)?.title ?? detailTitle;
    const token = nextToken();
    dispatch({ type: "renameStart", id, title, token });
    renameIssue(id, title).then(
      () => undefined,
      e => dispatch({ type: "renameErr", id, prev, token, message: messageOf(e) }),
    );
  }

  function close(id: number, scope: Scope) {
    if (s.closed.includes(id)) return;
    const token = nextToken();
    dispatch({ type: "closeStart", id, token, scope });
    closeIssue(id).then(
      () => undefined,
      e => dispatch({ type: "closeErr", id, token, scope, message: messageOf(e) }),
    );
  }

  function post() {
    const text = s.commentInput.trim();
    const id = s.selected;
    if (text === "" || id === null || user === "") return;
    const key = nextToken();
    dispatch({ type: "postStart", id, key, author: user, text });
    addComment(id, user, text).then(
      () => dispatch({ type: "postOk", key }),
      e => dispatch({ type: "postErr", id, key, message: messageOf(e) }),
    );
  }

  function addLabelClick() {
    const label = s.labelInput.trim();
    const id = s.selected;
    if (label === "" || id === null || s.labels.s !== "ok" || s.labels.v.includes(label)) return;
    const token = nextToken();
    dispatch({ type: "labelAddStart", id, label, token });
    addLabel(id, label).then(
      () => undefined,
      e => dispatch({ type: "labelAddErr", id, label, token, message: messageOf(e) }),
    );
  }

  function removeLabelClick(label: string) {
    const id = s.selected;
    if (id === null || s.labels.s !== "ok") return;
    const index = s.labels.v.indexOf(label);
    if (index < 0) return;
    const token = nextToken();
    dispatch({ type: "labelRemoveStart", id, label, index, token });
    removeLabel(id, label).then(
      () => undefined,
      e => dispatch({ type: "labelRemoveErr", id, label, index, token, message: messageOf(e) }),
    );
  }

  const visible =
    s.list.s === "ok"
      ? s.filter === "open"
        ? s.list.v.filter(x => !s.closed.includes(x.id))
        : s.list.v
      : [];
  const relatedTitle = relatedFor?.title ?? "";

  return (
    <div>
      <label>
        Current user{" "}
        <input data-testid="user" value={s.user} onChange={e => dispatch({ type: "user", value: e.target.value })} />
      </label>

      <div role="group" aria-label="Filter">
        <button
          type="button"
          data-testid="filter-open"
          aria-pressed={s.filter === "open"}
          onClick={() => setFilter("open")}
        >
          open
        </button>
        <button
          type="button"
          data-testid="filter-closed"
          aria-pressed={s.filter === "closed"}
          onClick={() => setFilter("closed")}
        >
          closed
        </button>
      </div>

      <div data-testid="list">
        {s.list.s === "loading" && `loading ${s.filter} issues`}
        {s.list.s === "error" && `list error: ${s.list.message}`}
        {s.list.s === "ok" && (
          <ul>
            {visible.map(issue => (
              <li key={issue.id}>
                <button
                  type="button"
                  data-testid="issue"
                  aria-pressed={selected === issue.id}
                  onClick={() => select(issue.id)}
                >
                  {`#${issue.id} ${issue.title} (${issue.assignee ?? "unassigned"})`}
                </button>
                <button type="button" data-testid="row-assign" onClick={() => assignTo(issue.id, "row")}>
                  {`assign to ${s.user}`}
                </button>
                {s.filter === "open" && (
                  <button type="button" data-testid="row-close" onClick={() => close(issue.id, "row")}>
                    close
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {s.rowError !== null && <p data-testid="row-error">{`row error: ${s.rowError}`}</p>}

      <section data-testid="detail">
        {selected === null && "select an issue"}
        {selected !== null && (
          <>
            {s.detail.s === "loading" && <p>{`loading #${selected}`}</p>}
            {s.detail.s === "error" && <p>{`detail error: ${s.detail.message}`}</p>}
            {s.detail.s === "ok" && s.detail.v === null && <p>{`detail error: issue #${selected} not found`}</p>}
            {s.detail.s === "ok" && s.detail.v !== null && (
              <>
                <h2>{`#${selected} ${s.detail.v.title}`}</h2>
                <p>{s.detail.v.body}</p>
              </>
            )}
            <button type="button" data-testid="retry" onClick={retry}>
              retry
            </button>

            <div>
              <button type="button" data-testid="assign" onClick={() => assignTo(selected, "detail")}>
                {`assign to ${s.user}`}
              </button>
              {s.assignError !== null && <p>{`assign error: ${s.assignError}`}</p>}
            </div>

            <div>
              <input
                data-testid="title-input"
                value={s.titleInput}
                onChange={e => dispatch({ type: "titleInput", value: e.target.value })}
              />
              <button type="button" data-testid="rename" onClick={() => rename(selected)}>
                rename
              </button>
              {s.renameError !== null && <p>{`rename error: ${s.renameError}`}</p>}
            </div>

            <div>
              <button type="button" data-testid="close" onClick={() => close(selected, "detail")}>
                close
              </button>
              {s.closeError !== null && <p>{`close error: ${s.closeError}`}</p>}
            </div>

            <section data-testid="comments">
              {s.comments.s === "loading" && <p>loading comments</p>}
              {s.comments.s === "error" && <p>{`comments error: ${s.comments.message}`}</p>}
              <ul>
                {s.comments.s === "ok" &&
                  s.comments.v.map((c, n) => (
                    <li key={`c${n}`} data-testid="comment">{`${c.author}: ${c.text}`}</li>
                  ))}
                {s.posts.map(p => (
                  <li key={`p${p.key}`} data-testid="comment">
                    {`${p.author}: ${p.text}${p.sending ? " (sending…)" : ""}`}
                  </li>
                ))}
              </ul>
              <input
                data-testid="comment-input"
                value={s.commentInput}
                onChange={e => dispatch({ type: "commentInput", value: e.target.value })}
              />
              <button type="button" data-testid="post" onClick={post}>
                post
              </button>
              {s.postError !== null && <p>{`post error: ${s.postError}`}</p>}
            </section>

            <section data-testid="labels">
              {s.labels.s === "loading" && <p>loading labels</p>}
              {s.labels.s === "error" && <p>{`labels error: ${s.labels.message}`}</p>}
              <ul>
                {s.labels.s === "ok" &&
                  s.labels.v.map((label, n) => (
                    <li key={`l${n}`}>
                      <span data-testid="label">{label}</span>{" "}
                      <button
                        type="button"
                        data-testid="remove-label"
                        onClick={() => removeLabelClick(label)}
                      >
                        {`remove ${label}`}
                      </button>
                    </li>
                  ))}
              </ul>
              <input
                data-testid="label-input"
                value={s.labelInput}
                onChange={e => dispatch({ type: "labelInput", value: e.target.value })}
              />
              <button type="button" data-testid="add-label" onClick={addLabelClick}>
                add label
              </button>
              {s.labelError !== null && <p>{`label error: ${s.labelError}`}</p>}
            </section>

            {s.detail.s === "ok" && s.detail.v !== null && (
              <section data-testid="related">
                {(s.related.s === "loading" || s.related.s === "idle") && <p>finding related help</p>}
                {s.related.s === "error" && <p>{`related help failed: ${s.related.message}`}</p>}
                {s.related.s === "ok" &&
                  (s.related.v.length === 0 ? (
                    <p>no related help</p>
                  ) : (
                    s.related.v.slice(0, 3).map(hit => (
                      <button
                        key={hit.id}
                        type="button"
                        data-testid="related-hit"
                        onClick={() => openRelated(relatedTitle, hit.id)}
                      >
                        {hit.name}
                      </button>
                    ))
                  ))}
              </section>
            )}
          </>
        )}
      </section>
    </div>
  );
}
