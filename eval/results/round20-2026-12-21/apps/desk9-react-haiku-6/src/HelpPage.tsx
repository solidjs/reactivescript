import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchItem, search } from "./api.js";
import { messageOf } from "./util";
import type { OpenHelp } from "./util";

export function HelpPage({ start }: { start: OpenHelp | null }) {
  const [query, setQuery] = useState(start?.query ?? "");
  const [selectedId, setSelectedId] = useState<number | null>(start?.hitId ?? null);

  const results = useQuery({
    queryKey: ["search", query],
    queryFn: () => search(query),
    enabled: query.length >= 2,
    placeholderData: keepPreviousData,
  });

  return (
    <div className="help-page">
      <label>
        Search help <input data-testid="query" value={query} onChange={e => setQuery(e.target.value)} />
      </label>

      <section data-testid="results" aria-label="Results">
        {query.length === 1 && <p>{`too short: ${query}`}</p>}
        {query.length >= 2 && (
          <>
            {(results.isPending || results.isPlaceholderData) && <p>searching…</p>}
            {results.isError && <p>{`search failed: ${messageOf(results.error)}`}</p>}
            {results.isSuccess && !results.isPlaceholderData && (
              <p>{`${results.data.length} results for ${query}`}</p>
            )}
            {results.data && (
              <ul>
                {results.data.map(hit => (
                  <li key={hit.id}>
                    <button type="button" data-testid="hit" onClick={() => setSelectedId(hit.id)}>
                      {`${hit.id === selectedId ? "> " : ""}${hit.name}`}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section data-testid="item" aria-label="Help item">
        {selectedId === null ? <p>pick a result</p> : <ItemPane key={selectedId} id={selectedId} />}
      </section>
    </div>
  );
}

function ItemPane({ id }: { id: number }) {
  const item = useQuery({ queryKey: ["item", id], queryFn: () => fetchItem(id) });

  if (item.isPending) return <p>loading…</p>;
  if (item.isError) {
    return (
      <>
        <p>{`failed: ${messageOf(item.error)}`}</p>
        <button type="button" data-testid="retry-item" onClick={() => void item.refetch()}>
          retry
        </button>
      </>
    );
  }
  if (item.data === null) return <p>{`item ${id} not found`}</p>;
  return (
    <div>
      <h3>{item.data.name}</h3>
      <p>{item.data.blurb}</p>
    </div>
  );
}
