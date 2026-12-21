import { useMachine } from "@xstate/react";
import { issuesMachine, type IssuesNav } from "../machines/issuesMachine";

export function IssuesPage({ nav }: { nav: IssuesNav }) {
  const [snap, send] = useMachine(issuesMachine, { input: nav });
  const c = snap.context;
  const open = c.filter === "open";

  const listLoading = snap.matches({ list: "loading" });
  const listLoaded = snap.matches({ list: "loaded" });
  const listFailed = snap.matches({ list: "failed" });

  const selected = c.selectedId !== null;
  const detailLoading = snap.matches({ selection: { selected: { detail: "loading" } } });
  const detailLoaded = snap.matches({ selection: { selected: { detail: "loaded" } } });
  const detailNotFound = snap.matches({ selection: { selected: { detail: "notFound" } } });
  const detailFailed = snap.matches({ selection: { selected: { detail: "failed" } } });
  const commentsLoading = snap.matches({ selection: { selected: { comments: "loading" } } });
  const commentsFailed = snap.matches({ selection: { selected: { comments: "failed" } } });
  const labelsLoading = snap.matches({ selection: { selected: { labels: "loading" } } });
  const labelsFailed = snap.matches({ selection: { selected: { labels: "failed" } } });
  const relatedSearching = snap.matches({ selection: { selected: { related: "searching" } } });
  const relatedFailed = snap.matches({ selection: { selected: { related: "failed" } } });

  return (
    <div>
      <label>
        Current user{" "}
        <input
          data-testid="user"
          value={c.user}
          onChange={(e) => send({ type: "user.set", value: e.target.value })}
        />
      </label>

      <div role="group" aria-label="Filter">
        <button
          type="button"
          data-testid="filter-open"
          aria-pressed={open}
          onClick={() => send({ type: "filter.set", filter: "open" })}
        >
          Open
        </button>
        <button
          type="button"
          data-testid="filter-closed"
          aria-pressed={!open}
          onClick={() => send({ type: "filter.set", filter: "closed" })}
        >
          Closed
        </button>
      </div>

      <section aria-label="Issue list">
        <div data-testid="list">
          {listLoading && <p>{`loading ${c.filter} issues`}</p>}
          {listFailed && <p>{`list error: ${c.errors.list}`}</p>}
          {listLoaded && (
            <ul>
              {c.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    data-testid="issue"
                    onClick={() => send({ type: "select", id: item.id })}
                  >
                    {`#${item.id} ${item.title} (${item.assignee ?? "unassigned"})`}
                  </button>
                  <button
                    type="button"
                    data-testid="row-assign"
                    onClick={() => send({ type: "row.assign", id: item.id })}
                  >
                    {`assign to ${c.user}`}
                  </button>
                  {open && (
                    <button
                      type="button"
                      data-testid="row-close"
                      onClick={() => send({ type: "row.close", id: item.id })}
                    >
                      close
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        {c.errors.row && <p data-testid="row-error">{`row error: ${c.errors.row}`}</p>}
      </section>

      <section data-testid="detail" aria-label="Issue detail">
        {!selected && <p>select an issue</p>}
        {c.selectedId !== null && (
          <>
            {detailLoading && <p>{`loading #${c.selectedId}`}</p>}
            {detailLoaded && c.issue && (
              <>
                <h3>{`#${c.issue.id} ${c.issue.title}`}</h3>
                <p>{c.issue.body}</p>
              </>
            )}
            {detailNotFound && <p>{`detail error: issue #${c.selectedId} not found`}</p>}
            {detailFailed && <p>{`detail error: ${c.errors.detail}`}</p>}
            <button type="button" data-testid="retry" onClick={() => send({ type: "detail.retry" })}>
              retry
            </button>

            <div>
              <button type="button" data-testid="assign" onClick={() => send({ type: "assign" })}>
                {`assign to ${c.user}`}
              </button>
              {c.errors.assign && <p>{`assign error: ${c.errors.assign}`}</p>}
            </div>

            <div>
              <input
                data-testid="title-input"
                aria-label="New title"
                value={c.drafts.title}
                onChange={(e) => send({ type: "draft.set", field: "title", value: e.target.value })}
              />
              <button type="button" data-testid="rename" onClick={() => send({ type: "rename" })}>
                rename
              </button>
              {c.errors.rename && <p>{`rename error: ${c.errors.rename}`}</p>}
            </div>

            <div>
              <button type="button" data-testid="close" onClick={() => send({ type: "close" })}>
                close
              </button>
              {c.errors.close && <p>{`close error: ${c.errors.close}`}</p>}
            </div>

            <section data-testid="comments" aria-label="Comments">
              {commentsLoading && <p>loading comments</p>}
              {commentsFailed && <p>{`comments error: ${c.errors.comments}`}</p>}
              <ul>
                {c.comments.map((comment, i) => (
                  <li key={`c${i}`} data-testid="comment">
                    {`${comment.author}: ${comment.text}`}
                  </li>
                ))}
                {c.posts.map((post) => (
                  <li key={post.key} data-testid="comment">
                    {`${post.author}: ${post.text}${post.sent ? "" : " (sending…)"}`}
                  </li>
                ))}
              </ul>
            </section>
            <div>
              <input
                data-testid="comment-input"
                aria-label="Comment"
                value={c.drafts.comment}
                onChange={(e) => send({ type: "draft.set", field: "comment", value: e.target.value })}
              />
              <button type="button" data-testid="post" onClick={() => send({ type: "post" })}>
                post
              </button>
              {c.errors.post && <p>{`post error: ${c.errors.post}`}</p>}
            </div>

            <section data-testid="labels" aria-label="Labels">
              {labelsLoading && <p>loading labels</p>}
              {labelsFailed && <p>{`labels error: ${c.errors.labels}`}</p>}
              <ul>
                {c.labels.map((label) => (
                  <li key={label}>
                    <span data-testid="label">{label}</span>
                    <button
                      type="button"
                      data-testid="remove-label"
                      onClick={() => send({ type: "label.remove", label })}
                    >
                      {`remove ${label}`}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <div>
              <input
                data-testid="label-input"
                aria-label="Label"
                value={c.drafts.label}
                onChange={(e) => send({ type: "draft.set", field: "label", value: e.target.value })}
              />
              <button type="button" data-testid="add-label" onClick={() => send({ type: "label.add" })}>
                add label
              </button>
              {c.errors.label && <p>{`label error: ${c.errors.label}`}</p>}
            </div>

            {detailLoaded && (
              <section data-testid="related" aria-label="Related help">
                {relatedSearching && <p>finding related help</p>}
                {relatedFailed && <p>{`related help failed: ${c.errors.related}`}</p>}
                {!relatedSearching && !relatedFailed && c.hits.length === 0 && <p>no related help</p>}
                {!relatedSearching &&
                  !relatedFailed &&
                  c.hits.slice(0, 3).map((hit) => (
                    <button
                      key={hit.id}
                      type="button"
                      data-testid="related-hit"
                      onClick={() => send({ type: "hit.open", id: hit.id })}
                    >
                      {hit.name}
                    </button>
                  ))}
              </section>
            )}
          </>
        )}
      </section>
    </div>
  );
}
