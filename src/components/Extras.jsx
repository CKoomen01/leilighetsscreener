// Delene i boligvisningen: forhandlingsrom, lagt ut på nytt, gatehistorikk, spørsmål til megler og stemme.
import { useState } from "react";
import { useApp } from "../lib/data.js";
import { generate } from "../lib/gemini.js";
import { perSqm } from "../lib/logic.js";
import { VOTES, bargaining, oslo, streetLog } from "../lib/more.js";
import { baseQuestions, questionPrompt } from "../lib/questions.js";
import { questionsStore, settingsStore, useStore } from "../lib/store.js";
import { date, dateY, kr, num, pct, plural, today } from "../lib/format.js";
import { Markdown } from "./ui.jsx";

const ROOM = { godt: "Godt rom for å by under", noe: "Noe rom for å by under", lite: "Lite rom for å by under" };

export function Vote({ id }) {
  const { votes, setVote, partner } = useApp();
  return (
    <div className="stemme">
      <div className="valg" role="group" aria-label="Din mening">{Object.entries(VOTES).map(([v, t]) => <button type="button" key={v} aria-pressed={votes[id] === v} onClick={() => setVote(id, v)}>{t}</button>)}</div>
      {partner && <span className="dempet">{partner.name || "Den andre"}: {partner.votes[id] ? VOTES[partner.votes[id]].toLowerCase() : "ikke svart"}</span>}
    </div>);
}

export function Bargain({ h }) {
  const { sold } = useApp();
  const b = bargaining(h, sold, today());
  if (!b) return null;
  return (
    <section><h3>Forhandlingsrom</h3>
      <p className={`rom ${b.room}`}><b>{ROOM[b.room]}</b></p>
      <ul className="grunner">{b.why.map(w => <li key={w.text} className={w.p > 0 ? "for" : w.p < 0 ? "mot" : ""}>{w.text}</li>)}</ul>
      <p className="fotnote">En pekepinn ut fra annonsene, ikke et råd om bud. Vi kjenner ikke interessen på visning eller hva selger godtar.</p>
    </section>);
}

export const Relist = ({ h }) => h.relist ? <p className="varsel">Trolig lagt ut på nytt. Samme bolig lå ute fra {dateY(h.relist.pub)} og ble borte rundt {date(h.relist.seen).replace(/\.$/, "")}. Da var prisantydningen {kr(h.relist.price)}, {h.relist.price === h.prices[0][1] ? "den samme som nå" : `så den nye annonsen startet ${pct(h.prices[0][1] / h.relist.price - 1, 1)}`}.</p> : null;

export function Street({ h }) {
  const { byId, open } = useApp();
  const rows = streetLog(h, [...byId.values()]);
  if (!rows) return null;
  const name = h.addr.split(",")[0].replace(/\s*\d.*$/, "");
  return (
    <section><h3>Ellers i {name}</h3>
      {!rows.length ? <p>Ingen andre boliger i gaten har ligget ute siden loggen startet.</p> : (
        <div className="rulle"><table className="tabell"><thead><tr><th>Adresse</th><th>Type</th><th className="h">m²</th><th className="h">Totalpris</th><th className="h">kr/m²</th><th>Status</th><th className="h">Dager</th></tr></thead>
          <tbody>{rows.slice(0, 30).map(({ h: x, building }) => <tr key={x.id}><td><button type="button" className="lenke" onClick={() => open(x.id)}>{x.addr.split(",")[0]}</button>{building && <small className="dempet"> samme nummer</small>}</td><td>{x.type}</td><td className="h">{num(x.sqm)}</td><td className="h">{kr(x.total)}</td><td className="h">{num(perSqm(x))}</td><td>{x.status === "solgt" ? `Solgt ${date(x.soldDate)}` : x.status ? "Trukket eller utløpt" : "Til salgs"}</td><td className="h">{x.status === "solgt" && x.days >= 0 ? num(x.days) : "–"}</td></tr>)}</tbody></table></div>)}
      {rows.length > 30 && <p className="fotnote">Viser 30 av {num(rows.length)}.</p>}
    </section>);
}

export function Questions({ h }) {
  const { setSettingsOpen, sold } = useApp();
  const [settings] = useStore(settingsStore);
  const [saved, setSaved] = useStore(questionsStore);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const own = baseQuestions(h, today()), ai = saved[h.id];
  const ask = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await generate(questionPrompt(h, own, bargaining(h, sold, today())));
      setSaved(s => Object.fromEntries([[h.id, { text: r.text, at: today(), price: h.price }], ...Object.entries(s).filter(([k]) => k !== h.id)].slice(0, 80)));
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  const copy = () => navigator.clipboard?.writeText(ai ? ai.text.replace(/\*\*/g, "") : own.map(q => `- ${q}`).join("\n")).then(() => setCopied(true));
  return (
    <section><h3>Spørsmål til megler</h3>
      {ai ? <><Markdown text={ai.text} /><p className="fotnote">Laget av Gemini {date(ai.at)} ut fra fakta i annonsen. Kontroller mot salgsoppgaven.{ai.price !== h.price && " Prisen er endret siden da."}</p></> : <ul className="punkter">{own.map(q => <li key={q}>{q}</li>)}</ul>}
      <div className="knapper">
        {settings.apiKey ? <button type="button" className="knapp" disabled={busy} onClick={ask}>{busy ? "Lager spørsmål …" : ai ? "Lag på nytt" : "Lag spørsmål med KI"}</button>
          : <button type="button" className="knapp lys" onClick={() => setSettingsOpen(true)}>Legg inn Gemini-nøkkel for KI-spørsmål</button>}
        <button type="button" className="lenke" onClick={copy}>{copied ? "Kopiert" : "Kopier"}</button>
      </div>
      {msg && <p role="alert">{msg}</p>}
    </section>);
}

export const viewingText = iso => { const o = oslo(iso); return `${new Date(`${o.day}T00:00:00Z`).toLocaleDateString("nb-NO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })} kl. ${o.time}`; };
export const Viewings = ({ h }) => h.viewings?.length ? <p>{plural(h.viewings.length, "Visning", "Visninger").replace(/^\d+ /, "")}: {h.viewings.map(viewingText).join(", ")}.</p> : null;
