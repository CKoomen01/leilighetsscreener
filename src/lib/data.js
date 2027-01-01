import { createContext, useContext, useEffect, useState } from "react";

const get = async name => {
  const r = await fetch(`./data/${name}.json`, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.json();
};

/** Boligene lastes først. Solgte, utvikling og markedstall kommer etter, og siden virker uten dem. */
export function useData() {
  const [d, setD] = useState({ homes: null, meta: null, sold: null, trends: null, market: null, error: null });
  useEffect(() => {
    const put = patch => setD(s => ({ ...s, ...patch }));
    Promise.all([get("homes"), get("meta")]).then(([homes, meta]) => put({ homes, meta })).catch(e => put({ error: String(e.message || e) }));
    get("sold").then(sold => put({ sold })).catch(() => put({ sold: [] }));
    get("trends").then(trends => put({ trends })).catch(() => put({ trends: { dates: [], series: {} } }));
    get("market").then(market => put({ market })).catch(() => put({ market: {} }));
  }, []);
  return d;
}

export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);
