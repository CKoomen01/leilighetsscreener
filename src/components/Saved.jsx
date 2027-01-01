import { useState } from "react";
import { useApp } from "../lib/data.js";
import { kr, plural } from "../lib/format.js";
import { SYNC_URL } from "../config.js";
import { HomeCard, HomeRow } from "./ui.jsx";
import { SharedLists, SharedSetup } from "./Shared.jsx";

export function ListTabs({ at }) {
  const { compare } = useApp();
  return <nav className="under-meny" aria-label="Lagret">{[["lagret", "Boliger"], ["visninger", "Visninger"], ["sammenlign", `Side om side${compare.length ? ` (${compare.length})` : ""}`]].map(([t, n]) => <a key={t} href={`#${t}`} aria-current={at === t ? "page" : undefined}>{n}</a>)}</nav>;
}

export default function Saved() {
  const { saved, byId, go, toggleSaved, notes, partner } = useApp();
  const [copied, setCopied] = useState(false);
  const list = saved.map(id => byId.get(id)).filter(Boolean);
  const active = list.filter(h => !h.status), ended = list.filter(h => h.status);
  const gone = saved.filter(id => !byId.has(id));
  const code = JSON.stringify(saved);
  return (
    <div className="side">
      <ListTabs at="lagret" />
      <h1 className="tittel">Lagret</h1>
      {partner ? <SharedLists /> : <>
      {!saved.length && <p className="ingress">Trykk på hjertet på en bolig for å samle den her. <button type="button" className="lenke" onClick={() => go("boliger")}>Se boligene</button></p>}
      {active.length > 0 && <ol className="kortliste">{active.map((h, i) => <HomeCard key={h.id} h={h} no={i + 1} />)}</ol>}
      {active.some(h => notes[h.id]) && <ul className="notater">{active.filter(h => notes[h.id]).map(h => <li key={h.id}><b>{h.addr}</b> {notes[h.id]}</li>)}</ul>}
      {ended.length > 0 && <section className="seksjon"><header className="seksjon-topp"><h2>Ikke lenger til salgs</h2></header><ol className="rekker">{ended.map((h, i) => <HomeRow key={h.id} h={h} no={i + 1} right={<><b>{h.status === "solgt" ? "Solgt" : "Avsluttet"}</b><small>{kr(h.lastPrice)}</small></>} />)}</ol></section>}
      </>}
      {SYNC_URL && <SharedSetup />}
      {gone.length > 0 && <p className="fotnote">{plural(gone.length, "lagret bolig", "lagrede boliger")} ligger utenfor området siden dekker nå. <button type="button" className="lenke" onClick={() => gone.forEach(toggleSaved)}>Fjern</button></p>}
      {saved.length > 0 && (
        <section className="seksjon"><header className="seksjon-topp"><h2>På e-post</h2></header>
          <p>Listen ligger bare i denne nettleseren. Vil du ha beskjed på e-post når en av dem selges eller endrer pris, kopierer du koden og limer den inn som secret med navnet LAGREDE på GitHub. Gjør det på nytt når listen endres.</p>
          <div className="knapper"><button type="button" className="knapp lys" onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true))}>{copied ? "Kopiert" : "Kopier koden"}</button><a className="lenke" href="https://github.com/CKoomen01/leilighetsscreener/settings/secrets/actions" target="_blank" rel="noreferrer">Åpne secrets på GitHub ↗</a></div>
        </section>)}
    </div>
  );
}
