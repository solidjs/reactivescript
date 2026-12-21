import { useEffect, type Dispatch } from "react";
import { fetchItem, search } from "./api";
import { messageOf, nextToken, type Action, type HelpState } from "./state";

interface Props {
  state: HelpState;
  dispatch: Dispatch<Action>;
}

export function HelpPage({ state: h, dispatch }: Props) {
  const searchReq = h.searchReq;
  useEffect(() => {
    if (searchReq === null) return;
    search(searchReq.q).then(
      hits => dispatch({ type: "searchOk", token: searchReq.token, q: searchReq.q, hits }),
      e => dispatch({ type: "searchErr", token: searchReq.token, message: messageOf(e) }),
    );
  }, [searchReq, dispatch]);

  const selected = h.selected;
  const itemToken = h.itemToken;
  useEffect(() => {
    if (selected === null) return;
    fetchItem(selected).then(
      item => dispatch({ type: "itemOk", token: itemToken, item }),
      e => dispatch({ type: "itemErr", token: itemToken, message: messageOf(e) }),
    );
  }, [selected, itemToken, dispatch]);

  const q = h.query;

  function retryItem() {
    if (selected === null) return;
    dispatch({ type: "helpSelect", id: selected, token: nextToken() });
  }

  return (
    <section>
      <label>
        Search{" "}
        <input
          data-testid="query"
          value={q}
          onChange={e => dispatch({ type: "helpQuery", query: e.target.value, token: nextToken() })}
        />
      </label>

      <div data-testid="results">
        {q.length === 1 && <p>{`too short: ${q}`}</p>}
        {q.length >= 2 && (
          <>
            {h.searching && <p>searching…</p>}
            {h.searchError !== null && <p>{`search failed: ${h.searchError}`}</p>}
            {h.results !== null && (
              <>
                <p>{`${h.results.hits.length} results for ${h.results.for}`}</p>
                <ul>
                  {h.results.hits.map(hit => (
                    <li key={hit.id}>
                      <button
                        type="button"
                        data-testid="hit"
                        onClick={() => dispatch({ type: "helpSelect", id: hit.id, token: nextToken() })}
                      >
                        {`${hit.id === h.selected ? "> " : ""}${hit.name}`}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>

      <section data-testid="item">
        {h.selected === null && "pick a result"}
        {h.selected !== null && h.item.s === "loading" && "loading…"}
        {h.selected !== null && h.item.s === "error" && (
          <>
            <p>{`failed: ${h.item.message}`}</p>
            <button type="button" data-testid="retry-item" onClick={retryItem}>
              retry
            </button>
          </>
        )}
        {h.selected !== null && h.item.s === "ok" && h.item.v === null && `item ${h.selected} not found`}
        {h.selected !== null && h.item.s === "ok" && h.item.v !== null && (
          <>
            <h2>{h.item.v.name}</h2>
            <p>{h.item.v.blurb}</p>
          </>
        )}
      </section>
    </section>
  );
}
