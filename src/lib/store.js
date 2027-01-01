// Alt du lagrer (boliger, salgspriser, notater, nøkkel) ligger bare i denne nettleseren.
import { useSyncExternalStore } from "react";

const mem = new Map();
const storage = typeof localStorage === "undefined"
  ? { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }
  : localStorage;
const isObj = v => v && typeof v === "object" && !Array.isArray(v);

function createStore(key, fallback) {
  let state = fallback;
  try {
    const raw = storage.getItem(key);
    if (raw != null) state = JSON.parse(raw);
  } catch { /* ødelagt verdi: bruk standard */ }
  if (isObj(fallback)) state = isObj(state) ? { ...fallback, ...state } : fallback;
  else if (Array.isArray(fallback) && !Array.isArray(state)) state = fallback;
  const subs = new Set();
  return {
    get: () => state,
    set(next) {
      state = typeof next === "function" ? next(state) : next;
      try { storage.setItem(key, JSON.stringify(state)); } catch { /* full eller blokkert */ }
      subs.forEach(fn => fn());
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

// Nøkkelnavnene fra forrige versjon beholdes, så API-nøkkel og favoritter følger med
export const settingsStore = createStore("ls.settings", { apiKey: "", model: "", models: [], theme: "system" });
export const savedStore = createStore("ls.favorites", []);
export const notesStore = createStore("bs.notater", {});
export const salesStore = createStore("bs.salgspriser", {}); // { finnkode: { price, added } }
export const chatStore = createStore("bs.chat", { msgs: [], contents: [] });

export const votesStore = createStore("bs.stemmer", {}); // { finnkode: "ja" | "kanskje" | "nei" }
export const sharedStore = createStore("bs.felles", { code: "", slot: "", name: "" });
export const compareStore = createStore("bs.sammenlign", []);
export const questionsStore = createStore("bs.sporsmal", {});
export const budgetStore = createStore("bs.budsjett", 4500000);

// Startfilteret: minst 50 m² og 1–2 soverom, alle boligtyper
export const START_FILTER = { kom: [], sub: [], grp: [], bed: [1, 2], minSqm: 50, maxPrice: 0, level: "", mode: "", onlyNew: false, onlyCut: false, q: "", sort: "billigst" };
export const NO_FILTER = { ...START_FILTER, bed: [], minSqm: 0 };
export const filtersStore = createStore("bs.filter", START_FILTER);

export function useStore(store) {
  return [useSyncExternalStore(store.subscribe, store.get, store.get), store.set];
}
