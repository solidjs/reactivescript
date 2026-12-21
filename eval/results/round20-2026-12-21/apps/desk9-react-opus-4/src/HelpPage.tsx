import { useState } from "react";
import * as api from "./api.js";
import type { Hit } from "./api.js";
import { useFetch } from "./useFetch";

const searchHelp = (q: string) => api.search(q);
const fetchItem = (id: number) => api.fetchItem(id);

type Props = { initialQuery?: string; initialSelected?: number | null };

export default function HelpPage({ initialQuery = "", initialSelected = null }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [queryEpoch, setQueryEpoch] = useState(0);
  const [selected, setSelected] = useState<number | null>(initialSelected);
  const [selectEpoch, setSelectEpoch] = useState(0);

  const searching = query.length >= 2;
  const results = useFetch(searchHelp, searching ? query : null, queryEpoch);
  const item = useFetch(fetchItem, selected, selectEpoch);

  function onQueryChange(q: string) {
    setQuery(q);
    setQueryEpoch(n => n + 1);
    if (q.length < 2) results.clearPrevious();
  }

  function select(hit: Hit) {
    if (hit.id === selected) return;
    setSelected(hit.id);
    setSelectEpoch(n => n + 1);
  }

  const renderHits = (q: string, hits: Hit[]) => (
    <>
      <p>
        {hits.length} results for {q}
      </p>
      <ul>
        {hits.map(h => (
          <li key={h.id}>
            <button
              type="button"
              data-testid="hit"
              className={h.id === selected ? "hit selected" : "hit"}
              onClick={() => select(h)}
            >
              {h.id === selected ? `> ${h.name}` : h.name}
            </button>
          </li>
        ))}
      </ul>
    </>
  );

  let resultsBody: React.ReactNode = null;
  if (query.length === 0) {
    resultsBody = null;
  } else if (!searching) {
    resultsBody = <p className="muted">too short: {query}</p>;
  } else if (results.state.status === "ok") {
    resultsBody = renderHits(query, results.state.data);
  } else if (results.state.status === "error") {
    resultsBody = <p className="error">search failed: {results.state.error}</p>;
  } else {
    resultsBody = (
      <>
        <p className="muted">searching…</p>
        {results.previous && renderHits(results.previous.arg, results.previous.data)}
      </>
    );
  }

  let itemBody: React.ReactNode;
  if (selected === null) {
    itemBody = <p className="muted">pick a result</p>;
  } else if (item.state.status === "ok") {
    const it = item.state.data;
    itemBody = it ? (
      <>
        <h2>{it.name}</h2>
        <p>{it.blurb}</p>
      </>
    ) : (
      <p className="error">item {selected} not found</p>
    );
  } else if (item.state.status === "error") {
    itemBody = (
      <>
        <p className="error">failed: {item.state.error}</p>
        <button type="button" data-testid="retry-item" onClick={item.reload}>
          retry
        </button>
      </>
    );
  } else {
    itemBody = <p className="muted">loading…</p>;
  }

  return (
    <div className="help">
      <label>
        search{" "}
        <input data-testid="query" value={query} onChange={e => onQueryChange(e.target.value)} />
      </label>
      <div className="panes">
        <div data-testid="results" className="list">
          {resultsBody}
        </div>
        <div data-testid="item" className="detail">
          {itemBody}
        </div>
      </div>
    </div>
  );
}
