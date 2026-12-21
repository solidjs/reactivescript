import { useEffect } from 'react';
import { useActorRef, useSelector } from '@xstate/react';
import type { ActorRefFrom } from 'xstate';
import type { DeskEvent } from './deskMachine';
import { issuesMachine, type IssuesContext } from './issuesMachine';

type Issues = ActorRefFrom<typeof issuesMachine>;

export function IssuesPage({ toDesk }: { toDesk: (event: DeskEvent) => void }) {
  const issues = useActorRef(issuesMachine);
  const ctx = useSelector(issues, (s) => s.context);

  useEffect(() => {
    const counts = issues.on('openCount', (e) => toDesk({ type: 'OPEN_COUNT', count: e.count }));
    const helps = issues.on('openHelp', (e) => toDesk({ type: 'OPEN_HELP', query: e.query, id: e.id }));
    return () => {
      counts.unsubscribe();
      helps.unsubscribe();
    };
  }, [issues, toDesk]);

  const { user, filter, list, rows, errors } = ctx;
  const visible = rows.filter((r) => !r.closing);

  return (
    <div className="issues">
      <div className="toolbar">
        <label>
          Current user{' '}
          <input
            data-testid="user"
            value={user}
            onChange={(e) => issues.send({ type: 'SET_USER', value: e.target.value })}
          />
        </label>
        <div role="group" aria-label="filter">
          <button
            type="button"
            data-testid="filter-open"
            aria-pressed={filter === 'open'}
            onClick={() => issues.send({ type: 'FILTER', filter: 'open' })}
          >
            open
          </button>
          <button
            type="button"
            data-testid="filter-closed"
            aria-pressed={filter === 'closed'}
            onClick={() => issues.send({ type: 'FILTER', filter: 'closed' })}
          >
            closed
          </button>
        </div>
      </div>

      <div className="split">
        <div>
          <div data-testid="list">
            {list.status === 'loading' && <p>{`loading ${filter} issues`}</p>}
            {list.status === 'failed' && <p>{`list error: ${list.message}`}</p>}
            {list.status === 'ok' && (
              <ul>
                {visible.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      data-testid="issue"
                      onClick={() => issues.send({ type: 'SELECT', id: row.id })}
                    >
                      {`#${row.id} ${row.title} (${row.assignee ?? 'unassigned'})`}
                    </button>
                    <button
                      type="button"
                      data-testid="row-assign"
                      onClick={() => issues.send({ type: 'ROW_ASSIGN', id: row.id })}
                    >
                      {`assign to ${user}`}
                    </button>
                    {filter === 'open' && (
                      <button
                        type="button"
                        data-testid="row-close"
                        onClick={() => issues.send({ type: 'ROW_CLOSE', id: row.id })}
                      >
                        close
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {errors.row && <p data-testid="row-error">{`row error: ${errors.row}`}</p>}
        </div>

        <Detail issues={issues} ctx={ctx} />
      </div>
    </div>
  );
}

function Detail({ issues, ctx }: { issues: Issues; ctx: IssuesContext }) {
  const { selectedId, detail, user, titleInput, commentInput, labelInput, errors, comments, pending, labels, related } =
    ctx;

  if (selectedId === undefined) {
    return (
      <section data-testid="detail">
        <p>select an issue</p>
      </section>
    );
  }

  return (
    <section data-testid="detail">
      {detail.status === 'loading' && <p>{`loading #${selectedId}`}</p>}
      {detail.status === 'ok' && (
        <>
          <h2>{`#${selectedId} ${detail.title}`}</h2>
          <p>{detail.body}</p>
        </>
      )}
      {detail.status === 'notFound' && <p>{`detail error: issue #${selectedId} not found`}</p>}
      {detail.status === 'failed' && <p>{`detail error: ${detail.message}`}</p>}
      <button type="button" data-testid="retry" onClick={() => issues.send({ type: 'RETRY_DETAIL' })}>
        retry
      </button>

      <div className="actions">
        <button type="button" data-testid="assign" onClick={() => issues.send({ type: 'DETAIL_ASSIGN' })}>
          {`assign to ${user}`}
        </button>
        {errors.assign && <p data-testid="assign-error">{errors.assign}</p>}
      </div>

      <div className="actions">
        <input
          data-testid="title-input"
          value={titleInput}
          onChange={(e) => issues.send({ type: 'TYPE_TITLE', value: e.target.value })}
        />
        <button type="button" data-testid="rename" onClick={() => issues.send({ type: 'RENAME' })}>
          rename
        </button>
        {errors.rename && <p>{`rename error: ${errors.rename}`}</p>}
      </div>

      <div className="actions">
        <button type="button" data-testid="close" onClick={() => issues.send({ type: 'DETAIL_CLOSE' })}>
          close
        </button>
        {errors.close && <p>{`close error: ${errors.close}`}</p>}
      </div>

      <section data-testid="comments">
        {comments.status === 'loading' && <p>loading comments</p>}
        {comments.status === 'failed' && <p>{`comments error: ${comments.message}`}</p>}
        {comments.status === 'ok' && (
          <ul>
            {comments.items.map((c, i) => (
              <li key={`c${i}`} data-testid="comment">
                {`${c.author}: ${c.text}`}
              </li>
            ))}
            {pending.map((p) => (
              <li key={`p${p.key}`} data-testid="comment">
                {`${p.author}: ${p.text} (sending…)`}
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="actions">
        <input
          data-testid="comment-input"
          value={commentInput}
          onChange={(e) => issues.send({ type: 'TYPE_COMMENT', value: e.target.value })}
        />
        <button type="button" data-testid="post" onClick={() => issues.send({ type: 'POST' })}>
          post
        </button>
        {errors.post && <p>{`post error: ${errors.post}`}</p>}
      </div>

      <section data-testid="labels">
        {labels.status === 'loading' && <p>loading labels</p>}
        {labels.status === 'failed' && <p>{`labels error: ${labels.message}`}</p>}
        {labels.status === 'ok' && (
          <ul>
            {labels.items.map((l) => (
              <li key={l}>
                <span data-testid="label">{l}</span>{' '}
                <button
                  type="button"
                  data-testid="remove-label"
                  onClick={() => issues.send({ type: 'REMOVE_LABEL', label: l })}
                >
                  {`remove ${l}`}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="actions">
        <input
          data-testid="label-input"
          value={labelInput}
          onChange={(e) => issues.send({ type: 'TYPE_LABEL', value: e.target.value })}
        />
        <button type="button" data-testid="add-label" onClick={() => issues.send({ type: 'ADD_LABEL' })}>
          add label
        </button>
        {errors.label && <p>{`label error: ${errors.label}`}</p>}
      </div>

      {detail.status === 'ok' && (
        <section data-testid="related">
          {related.status === 'loading' && <p>finding related help</p>}
          {related.status === 'failed' && <p>{`related help failed: ${related.message}`}</p>}
          {related.status === 'ok' && related.hits.length === 0 && <p>no related help</p>}
          {related.status === 'ok' &&
            related.hits.map((h) => (
              <button
                key={h.id}
                type="button"
                data-testid="related-hit"
                onClick={() => issues.send({ type: 'RELATED_HIT', id: h.id })}
              >
                {h.name}
              </button>
            ))}
        </section>
      )}
    </section>
  );
}
