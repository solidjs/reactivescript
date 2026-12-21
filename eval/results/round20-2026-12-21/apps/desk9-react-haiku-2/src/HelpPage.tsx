import { useEffect, useState, type ReactNode } from "react";
import { fetchItem, search, type Hit, type Item } from "./api.js";
import { messageOf, type Load } from "./util";

/** what the help page starts with when opened from elsewhere (a related hit) */
export type HelpSeed = { query: string; id: number };

type Outcome =
  | { q: string; status: "ok"; hits: Hit[] }
  | { q: string; status: "error"; message: string };

type SearchView = {
  latest: Outcome | null;
  /** the last successful answer, kept on screen while a newer search is in the air */
  lastHits: { q: string; hits: Hit[] } | null;
};

export function HelpPage({ seed }: { seed: HelpSeed | null }) {
  const [query, setQuery] = useState(seed?.query ?? "");
  const [selected, setSelected] = useState<number | null>(seed?.id ?? null);
  const [view, setView] = useState<SearchView>({ latest: null, lastHits: null });

  useEffect(() => {
    if (query.length < 2) return;
    let live = true;
    search(query).then(
      hits => {
        if (!live) return;
        setView({ latest: { q: query, status: "ok", hits }, lastHits: { q: query, hits } });
      },
      e => {
        if (!live) return;
        setView(v => ({
          latest: { q: query, status: "error", message: messageOf(e) },
          lastHits: v.lastHits,
        }));
      },
    );
    return () => {
      live = false;
    };
  }, [query]);

  const { latest, lastHits } = view;
  const searching = query.length >= 2 && (latest === null || latest.q !== query);

  function hitList(q: string, hits: Hit[]): ReactNode {
    return (
      <>
        <p>{`${hits.length} results for ${q}`}</p>
        <ul>
          {hits.map(hit => (
            <li key={hit.id}>
              <button type="button" data-testid="hit" onClick={() => setSelected(hit.id)}>
                {`${hit.id === selected ? "> " : ""}${hit.name}`}
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  }

  let results: ReactNode = null;
  if (query.length === 1) {
    results = <p>{`too short: ${query}`}</p>;
  } else if (query.length >= 2) {
    if (searching) {
      results = (
        <>
          <p>searching…</p>
          {lastHits !== null && hitList(lastHits.q, lastHits.hits)}
        </>
      );
    } else if (latest?.status === "error") {
      results = <p>{`search failed: ${latest.message}`}</p>;
    } else if (latest !== null) {
      results = hitList(latest.q, latest.hits);
    }
  }

  return (
    <div>
      <label>
        Search help{" "}
        <input data-testid="query" value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      <div data-testid="results">{results}</div>
      <section data-testid="item">
        {selected === null ? "pick a result" : <ItemPane key={selected} id={selected} />}
      </section>
    </div>
  );
}

function ItemPane({ id }: { id: number }) {
  const [state, setState] = useState<Load<Item | null>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    fetchItem(id).then(
      value => {
        if (live) setState({ status: "ok", value });
      },
      e => {
        if (live) setState({ status: "error", message: messageOf(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  if (state.status === "loading") return <p>loading…</p>;
  if (state.status === "error") {
    return (
      <div>
        <p>{`failed: ${state.message}`}</p>
        <button
          type="button"
          data-testid="retry-item"
          onClick={() => {
            setState({ status: "loading" });
            setAttempt(a => a + 1);
          }}
        >
          retry
        </button>
      </div>
    );
  }
  if (state.value === null) return <p>{`item ${id} not found`}</p>;
  return (
    <div>
      <h3>{state.value.name}</h3>
      <p>{state.value.blurb}</p>
    </div>
  );
}
