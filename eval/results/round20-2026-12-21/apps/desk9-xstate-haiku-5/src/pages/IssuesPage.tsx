import { useEffect } from 'react';
import { useActorRef, useSelector } from '@xstate/react';
import type { SnapshotFrom } from 'xstate';
import { issuesMachine } from '../machines/issues';

type Props = {
  onOpenCount: (count: number) => void;
  onOpenHelp: (query: string, hitId: number) => void;
};

export function IssuesPage({ onOpenCount, onOpenHelp }: Props) {
  const actor = useActorRef(issuesMachine);
  const state = useSelector(actor, (s) => s);
  const c = state.context;

  // Report the open-issue count whenever the open list is showing and loaded; the app keeps it across pages.
  useEffect(() => {
    const report = (snap: SnapshotFrom<typeof issuesMachine>) => {
      if (snap.matches({ list: 'ready' }) && snap.context.filter === 'open') {
        onOpenCount(snap.context.issues.length);
      }
    };
    report(actor.getSnapshot());
    const sub = actor.subscribe(report);
    return () => sub.unsubscribe();
  }, [actor, onOpenCount]);

  const send = actor.send;
  const selected = c.selectedId;
  const detailLoaded = state.matches({ selection: { selected: { detail: 'loaded' } } });
  const detailLoading = state.matches({ selection: { selected: { detail: 'loading' } } });
  const detailMissing = state.matches({ selection: { selected: { detail: 'missing' } } });
  const detailFailed = state.matches({ selection: { selected: { detail: 'failed' } } });
  const commentsLoading = state.matches({ selection: { selected: { commentsLoad: 'loading' } } });
  const commentsFailed = state.matches({ selection: { selected: { commentsLoad: 'failed' } } });
  const labelsLoading = state.matches({ selection: { selected: { labelsLoad: 'loading' } } });
  const labelsFailed = state.matches({ selection: { selected: { labelsLoad: 'failed' } } });
  const relatedSearching = state.matches({ selection: { selected: { detail: { loaded: 'searching' } } } });
  const relatedFound = state.matches({ selection: { selected: { detail: { loaded: 'found' } } } });
  const relatedFailed = state.matches({ selection: { selected: { detail: { loaded: 'failed' } } } });

  return (
    <main>
      <div>
        <label>
          Current user{' '}
          <input data-testid="user" value={c.user} onChange={(e) => send({ type: 'SET_USER', value: e.target.value })} />
        </label>
      </div>

      <div>
        <button
          data-testid="filter-open"
          aria-pressed={c.filter === 'open'}
          onClick={() => send({ type: 'SET_FILTER', filter: 'open' })}
        >
          open
        </button>
        <button
          data-testid="filter-closed"
          aria-pressed={c.filter === 'closed'}
          onClick={() => send({ type: 'SET_FILTER', filter: 'closed' })}
        >
          closed
        </button>
      </div>

      <section data-testid="list">
        {state.matches({ list: 'loading' }) && <p>{`loading ${c.filter} issues`}</p>}
        {state.matches({ list: 'failed' }) && <p>{`list error: ${c.listError}`}</p>}
        {state.matches({ list: 'ready' }) && (
          <ul>
            {c.issues.map((issue) => (
              <li key={issue.id}>
                <button data-testid="issue" onClick={() => send({ type: 'SELECT', id: issue.id })}>
                  {`#${issue.id} ${issue.title} (${issue.assignee ?? 'unassigned'})`}
                </button>
                <button data-testid="row-assign" onClick={() => send({ type: 'ROW_ASSIGN', id: issue.id })}>
                  {`assign to ${c.user}`}
                </button>
                {c.filter === 'open' && (
                  <button data-testid="row-close" onClick={() => send({ type: 'ROW_CLOSE', id: issue.id })}>
                    close
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {c.rowError !== undefined && <p data-testid="row-error">{`row error: ${c.rowError}`}</p>}
      </section>

      <section data-testid="detail">
        {selected === undefined && 'select an issue'}
        {selected !== undefined && (
          <>
            {detailLoading && <p>{`loading #${selected}`}</p>}
            {detailMissing && <p>{`detail error: issue #${selected} not found`}</p>}
            {detailFailed && <p>{`detail error: ${c.errors.detail}`}</p>}
            {detailLoaded && c.detail && (
              <>
                <h2>{`#${c.detail.id} ${c.detail.title}`}</h2>
                <p>{c.detail.body}</p>
              </>
            )}
            <button data-testid="retry" onClick={() => send({ type: 'RETRY' })}>
              retry
            </button>

            <div>
              <button data-testid="assign" onClick={() => send({ type: 'ASSIGN' })}>
                {`assign to ${c.user}`}
              </button>
              {c.errors.assign !== undefined && <p>{`assign error: ${c.errors.assign}`}</p>}
            </div>

            <div>
              <input
                data-testid="title-input"
                value={c.titleDraft}
                onChange={(e) => send({ type: 'SET_TITLE', value: e.target.value })}
              />
              <button data-testid="rename" onClick={() => send({ type: 'RENAME' })}>
                rename
              </button>
              {c.errors.rename !== undefined && <p>{`rename error: ${c.errors.rename}`}</p>}
            </div>

            <div>
              <button data-testid="close" onClick={() => send({ type: 'CLOSE' })}>
                close
              </button>
              {c.errors.close !== undefined && <p>{`close error: ${c.errors.close}`}</p>}
            </div>

            {detailLoaded && (
              <section data-testid="related">
                {relatedSearching && 'finding related help'}
                {relatedFailed && `related help failed: ${c.errors.related}`}
                {relatedFound &&
                  (c.related.length === 0 ? (
                    'no related help'
                  ) : (
                    c.related.map((hit) => (
                      <button
                        key={hit.id}
                        data-testid="related-hit"
                        onClick={() => onOpenHelp(c.detail?.title ?? '', hit.id)}
                      >
                        {hit.name}
                      </button>
                    ))
                  ))}
              </section>
            )}

            <section data-testid="comments">
              {commentsLoading && 'loading comments'}
              {commentsFailed && `comments error: ${c.errors.comments}`}
              {!commentsFailed && (
                <ul>
                  {c.comments.map((cm, i) => (
                    <li key={i} data-testid="comment">
                      {`${cm.author}: ${cm.text}${cm.sending ? ' (sending…)' : ''}`}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div>
              <input
                data-testid="comment-input"
                value={c.commentDraft}
                onChange={(e) => send({ type: 'SET_COMMENT', value: e.target.value })}
              />
              <button data-testid="post" onClick={() => send({ type: 'POST' })}>
                post
              </button>
              {c.errors.post !== undefined && <p>{`post error: ${c.errors.post}`}</p>}
            </div>

            <section data-testid="labels">
              {labelsLoading && 'loading labels'}
              {labelsFailed && `labels error: ${c.errors.labels}`}
              {!labelsFailed && (
                <ul>
                  {c.labels.map((label) => (
                    <li key={label}>
                      <span data-testid="label">{label}</span>
                      <button data-testid="remove-label" onClick={() => send({ type: 'REMOVE_LABEL', label })}>
                        {`remove ${label}`}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div>
              <input
                data-testid="label-input"
                value={c.labelDraft}
                onChange={(e) => send({ type: 'SET_LABEL', value: e.target.value })}
              />
              <button data-testid="add-label" onClick={() => send({ type: 'ADD_LABEL' })}>
                add label
              </button>
              {c.errors.label !== undefined && <p>{`label error: ${c.errors.label}`}</p>}
            </div>
          </>
        )}
      </section>
    </main>
  );
}
