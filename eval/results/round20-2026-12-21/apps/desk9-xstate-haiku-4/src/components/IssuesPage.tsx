import { useMemo } from 'react';
import { useActorRef, useSelector } from '@xstate/react';
import type { AnyActorRef } from 'xstate';
import { issuesMachine } from '../machines/issues';

export default function IssuesPage({ app }: { app: AnyActorRef }) {
  const input = useMemo(() => ({ app }), [app]);
  const actor = useActorRef(issuesMachine, { input });
  const snap = useSelector(actor, (s) => s);
  const ctx = snap.context;

  const listLoading = snap.matches({ list: 'loading' });
  const listReady = snap.matches({ list: 'ready' });
  const rows = ctx.filter === 'open' ? ctx.openRows : ctx.closedRows;
  const selected = snap.matches({ selection: 'selected' });
  const detailLoading = snap.matches({ selection: { selected: { detail: 'loading' } } });
  const detailLoaded = snap.matches({ selection: { selected: { detail: 'loaded' } } });
  const detailNotFound = snap.matches({ selection: { selected: { detail: 'notFound' } } });
  const detailFailed = snap.matches({ selection: { selected: { detail: 'failed' } } });
  const relatedSearching = snap.matches({ selection: { selected: { detail: { loaded: 'searching' } } } });
  const relatedReady = snap.matches({ selection: { selected: { detail: { loaded: 'ready' } } } });
  const relatedFailed = snap.matches({ selection: { selected: { detail: { loaded: 'failed' } } } });
  const commentsLoading = snap.matches({ selection: { selected: { comments: 'loading' } } });
  const labelsLoading = snap.matches({ selection: { selected: { labels: 'loading' } } });

  return (
    <section aria-label="Issues">
      <label>
        Current user{' '}
        <input
          data-testid="user"
          value={ctx.user}
          onChange={(e) => actor.send({ type: 'SET_USER', user: e.target.value })}
        />
      </label>

      <div>
        <button
          type="button"
          data-testid="filter-open"
          aria-pressed={ctx.filter === 'open'}
          onClick={() => actor.send({ type: 'SET_FILTER', filter: 'open' })}
        >
          Open
        </button>
        <button
          type="button"
          data-testid="filter-closed"
          aria-pressed={ctx.filter === 'closed'}
          onClick={() => actor.send({ type: 'SET_FILTER', filter: 'closed' })}
        >
          Closed
        </button>
      </div>

      <div data-testid="list">
        {listLoading ? <p>{`loading ${ctx.filter} issues`}</p> : null}
        {ctx.listError ? <p>{ctx.listError}</p> : null}
        {listReady && rows ? (
          <ul>
            {rows.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  data-testid="issue"
                  onClick={() => actor.send({ type: 'SELECT', id: r.id })}
                >
                  {`#${r.id} ${r.title} (${r.assignee ?? 'unassigned'})`}
                </button>
                <button type="button" data-testid="row-assign" onClick={() => actor.send({ type: 'ASSIGN_ROW', id: r.id })}>
                  {`assign to ${ctx.user}`}
                </button>
                {ctx.filter === 'open' ? (
                  <button type="button" data-testid="row-close" onClick={() => actor.send({ type: 'CLOSE_ROW', id: r.id })}>
                    close
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {ctx.rowError ? <p data-testid="row-error">{ctx.rowError}</p> : null}
      </div>

      <div data-testid="detail">
        {!selected ? <p>select an issue</p> : null}
        {selected && detailLoading ? <p>{`loading #${ctx.selectedId}`}</p> : null}
        {selected && detailLoaded && ctx.detail ? (
          <>
            <h2>{`#${ctx.detail.id} ${ctx.detail.title}`}</h2>
            <p>{ctx.detail.body}</p>
          </>
        ) : null}
        {detailNotFound ? <p>{`detail error: issue #${ctx.selectedId} not found`}</p> : null}
        {detailFailed ? <p>{ctx.detailError}</p> : null}

        {selected ? (
          <div>
            <button type="button" data-testid="retry" onClick={() => actor.send({ type: 'RETRY_DETAIL' })}>
              retry
            </button>
            <button type="button" data-testid="assign" onClick={() => actor.send({ type: 'ASSIGN_DETAIL' })}>
              {`assign to ${ctx.user}`}
            </button>
            {ctx.assignError ? <p>{ctx.assignError}</p> : null}

            <input
              data-testid="title-input"
              value={ctx.titleDraft}
              onChange={(e) => actor.send({ type: 'TYPE_TITLE', value: e.target.value })}
            />
            <button type="button" data-testid="rename" onClick={() => actor.send({ type: 'RENAME' })}>
              rename
            </button>
            {ctx.renameError ? <p>{ctx.renameError}</p> : null}

            <button type="button" data-testid="close" onClick={() => actor.send({ type: 'CLOSE_DETAIL' })}>
              close
            </button>
            {ctx.closeError ? <p>{ctx.closeError}</p> : null}
          </div>
        ) : null}

        {selected ? (
          <section data-testid="comments">
            {commentsLoading ? <p>loading comments</p> : null}
            {ctx.commentsError ? <p>{ctx.commentsError}</p> : null}
            <ul>
              {ctx.comments.map((c, i) => (
                <li key={c.key ?? `c${i}`} data-testid="comment">
                  {`${c.author}: ${c.text}${c.sending ? ' (sending…)' : ''}`}
                </li>
              ))}
            </ul>
            <input
              data-testid="comment-input"
              value={ctx.commentDraft}
              onChange={(e) => actor.send({ type: 'TYPE_COMMENT', value: e.target.value })}
            />
            <button type="button" data-testid="post" onClick={() => actor.send({ type: 'POST' })}>
              post
            </button>
            {ctx.postError ? <p>{ctx.postError}</p> : null}
          </section>
        ) : null}

        {selected ? (
          <section data-testid="labels">
            {labelsLoading ? <p>loading labels</p> : null}
            {ctx.labelsError ? <p>{ctx.labelsError}</p> : null}
            <ul>
              {ctx.labels.map((l) => (
                <li key={l}>
                  <span data-testid="label">{l}</span>
                  <button
                    type="button"
                    data-testid="remove-label"
                    onClick={() => actor.send({ type: 'REMOVE_LABEL', label: l })}
                  >
                    {`remove ${l}`}
                  </button>
                </li>
              ))}
            </ul>
            <input
              data-testid="label-input"
              value={ctx.labelDraft}
              onChange={(e) => actor.send({ type: 'TYPE_LABEL', value: e.target.value })}
            />
            <button type="button" data-testid="add-label" onClick={() => actor.send({ type: 'ADD_LABEL' })}>
              add label
            </button>
            {ctx.labelError ? <p>{ctx.labelError}</p> : null}
          </section>
        ) : null}

        {selected && detailLoaded ? (
          <section data-testid="related">
            {relatedSearching ? <p>finding related help</p> : null}
            {relatedReady && ctx.related ? (
              ctx.related.length === 0 ? (
                <p>no related help</p>
              ) : (
                ctx.related.slice(0, 3).map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    data-testid="related-hit"
                    onClick={() =>
                      app.send({ type: 'SHOW_HELP', seed: { query: ctx.detail?.title ?? '', id: h.id } })
                    }
                  >
                    {h.name}
                  </button>
                ))
              )
            ) : null}
            {relatedFailed ? <p>{ctx.relatedError}</p> : null}
          </section>
        ) : null}
      </div>
    </section>
  );
}
