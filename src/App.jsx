import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppCtx, useData } from "./lib/data.js";
import { compareStore, filtersStore, notesStore, salesStore, savedStore, settingsStore, sharedStore, useStore, votesStore } from "./lib/store.js";
import { date, dateY, num } from "./lib/format.js";
import { SYNC_URL } from "./config.js";
import { pull, push, validCode } from "./lib/shared.js";
import { bilder } from "./components/ui.jsx";
import Front from "./components/Front.jsx";
import Homes from "./components/Homes.jsx";
import Districts from "./components/Districts.jsx";
import Trends from "./components/Trends.jsx";
import Sold from "./components/Sold.jsx";
import Saved from "./components/Saved.jsx";
import Plan from "./components/Plan.jsx";
import Compare from "./components/Compare.jsx";
import Weekly from "./components/Weekly.jsx";
import { Join } from "./components/Shared.jsx";
import Detail from "./components/Detail.jsx";
import Chat from "./components/Chat.jsx";
import Settings from "./components/Settings.jsx";

const TABS = [["forside", "Forside"], ["ukens", "Ukens"], ["boliger", "Boliger"], ["kart", "Kart"], ["bydeler", "Bydeler"], ["utvikling", "Utvikling"], ["solgt", "Solgt"], ["lagret", "Lagret"]];
// Undersider av Lagret, uten egen plass i menyen
const SUBPAGES = ["visninger", "sammenlign"];
const VIEW = { forside: Front, ukens: Weekly, visninger: Plan, sammenlign: Compare, boliger: Homes, kart: Homes, bydeler: Districts, utvikling: Trends, solgt: Sold, lagret: Saved };

// Adressen er #fane eller #fane/finnkode, så tilbakeknappen og bokmerker virker
const readHash = () => {
  const [t, id] = window.location.hash.slice(1).split("/");
  return { tab: Object.hasOwn(VIEW, t) ? t : "forside", id: id || null, invite: t === "bli-med" && validCode(id) ? id : null };
};

export default function App() {
  const d = useData();
  const [{ tab, id, invite }, setRoute] = useState(readHash);
  const [filters, setFilters] = useStore(filtersStore);
  const [saved, setSaved] = useStore(savedStore);
  const [notes, setNotes] = useStore(notesStore);
  const [sales, setSales] = useStore(salesStore);
  const [settings, setSettings] = useStore(settingsStore);
  const [votes, setVotes] = useStore(votesStore);
  const [shared, setShared] = useStore(sharedStore);
  const [compare, setCompare] = useStore(compareStore);
  const [partner, setPartner] = useState(null);
  const [syncState, setSyncState] = useState("");
  const [ready, setReady] = useState(""); // koden der egen side av listen er hentet, så vi aldri skriver over den med en tom
  const [chat, setChat] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sysDark, setSysDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);

  useEffect(() => {
    const on = () => setRoute(readHash());
    window.addEventListener("hashchange", on);
    const mq = matchMedia("(prefers-color-scheme: dark)"), dark = e => setSysDark(e.matches);
    mq.addEventListener("change", dark);
    return () => { window.removeEventListener("hashchange", on); mq.removeEventListener("change", dark); };
  }, []);
  const theme = settings.theme === "system" ? (sysDark ? "dark" : "light") : settings.theme;
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  useEffect(() => { window.scrollTo(0, 0); }, [tab]);

  // Felles liste: hver person skriver bare sin egen side, så ingen kan overskrive den andre
  const { code, slot, name } = shared;
  useEffect(() => {
    if (!SYNC_URL || !code) { setPartner(null); setReady(""); return; }
    let on = true;
    const other = slot === "a" ? "b" : "a";
    const load = () => document.visibilityState === "visible" && pull(SYNC_URL, code, other).then(d => { if (on) { setPartner(d); setSyncState("ok"); } }).catch(() => on && setSyncState("feil"));
    const first = () => pull(SYNC_URL, code, slot).then(d => {
      if (!on) return;
      if (d) { setVotes(v => ({ ...d.votes, ...v })); setSaved(l => [...new Set([...l, ...d.saved])]); }
      setReady(code);
    }).catch(() => on && setSyncState("feil"));
    first(); load();
    const t = setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    return () => { on = false; clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, [code, slot, setVotes, setSaved]);
  useEffect(() => {
    if (!SYNC_URL || !code || ready !== code) return;
    const t = setTimeout(() => push(SYNC_URL, code, slot, { name, votes, saved }).then(() => setSyncState("ok")).catch(() => setSyncState("feil")), 1500);
    return () => clearTimeout(t);
  }, [code, slot, name, votes, saved, ready]);
  const setVote = useCallback((x, v) => setVotes(({ [x]: old, ...rest }) => (old === v ? rest : { ...rest, [x]: v })), [setVotes]);

  const go = useCallback(t => { window.location.hash = t; }, []);
  const open = useCallback(h => { window.location.hash = `${readHash().tab}/${h}`; }, []);
  const close = useCallback(() => { window.location.hash = readHash().tab; }, []);
  const toggleSaved = useCallback(x => setSaved(l => (l.includes(x) ? l.filter(y => y !== x) : [x, ...l])), [setSaved]);
  const byId = useMemo(() => new Map([...(d.sold || []), ...(d.homes || [])].map(h => [h.id, h])), [d.homes, d.sold]);

  const ctx = { ...d, tab, filters, setFilters, saved, toggleSaved, notes, setNotes, sales, setSales, votes, setVote, shared, setShared, partner, syncState, compare, setCompare, byId, go, open, close, theme, setSettingsOpen };
  const ref = useRef(ctx);
  ref.current = ctx;
  ctx.getCtx = useCallback(() => ref.current, []);

  const View = VIEW[tab];
  const home = id && byId.get(id);
  const front = (tab === "forside" || tab === "ukens") && d.homes;
  const navTab = SUBPAGES.includes(tab) ? "lagret" : tab;
  return (
    <AppCtx.Provider value={ctx}>
      <a className="hopp" href="#innhold" onClick={e => { e.preventDefault(); document.getElementById("innhold").focus(); }}>Hopp til innholdet</a>
      <header className={`topp ${front ? "over-bilde" : ""}`}>
        <a className="ordmerke" href="#forside">Boligscreener <span>Nord-Jæren</span></a>
        <nav aria-label="Faner">{TABS.map(([t, n]) => <a key={t} href={`#${t}`} aria-current={navTab === t ? "page" : undefined}>{n}{t === "lagret" && saved.length > 0 && <sup>{saved.length}</sup>}</a>)}</nav>
        <div className="topp-valg"><button type="button" onClick={() => setChat(c => !c)} aria-expanded={chat}>Spør</button><button type="button" aria-label={theme === "dark" ? "Bytt til lyst" : "Bytt til mørkt"} onClick={() => setSettings(s => ({ ...s, theme: theme === "dark" ? "light" : "dark" }))}>{theme === "dark" ? "Lyst" : "Mørkt"}</button></div>
      </header>
      <main id="innhold" tabIndex={-1}>
        {d.error ? <div className="side"><h1 className="tittel">Fikk ikke hentet boligene</h1><p>{d.error}. Prøv å laste siden på nytt.</p></div>
          : !d.homes ? <div className="side"><p className="tom" role="status">Henter boligene …</p></div>
          : <View key={tab === "kart" ? "boliger" : tab} map={tab === "kart"} />}
      </main>
      <footer className="bunn">
        <p>{d.meta && <>Oppdatert {dateY(d.meta.updated)}. {num(d.homes?.length)} boliger til salgs, {num(d.sold?.filter(h => h.status === "solgt").length)} solgte i loggen.{d.meta.stale && ` Siste innhenting feilet, tallene er fra ${date(d.meta.lastOk)}.`}</>}</p>
        <p>Prisene er prisantydninger fra Finn, ikke takst eller salgspris. Statistikk fra SSB. Kart fra OpenStreetMap. Les tilstandsrapport og salgsoppgave før dere byr.</p>
        <details><summary>Bilder</summary><ul>{Object.entries(bilder).map(([k, b]) => <li key={k}><a href={b.page} target="_blank" rel="noreferrer">{b.alt}</a>, {b.credit}, {b.license}</li>)}</ul></details>
        <button type="button" className="lenke" onClick={() => setSettingsOpen(true)}>Innstillinger</button>
      </footer>
      {home && <Detail key={home.id} h={home} />}
      {invite && SYNC_URL && invite !== code && <Join code={invite} onDone={() => go("lagret")} />}
      {chat && <Chat onClose={() => setChat(false)} />}
      {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} />}
    </AppCtx.Provider>
  );
}
