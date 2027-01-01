import { useMemo, useState } from "react";
import { useApp } from "../lib/data.js";
import { GRP, KOMMUNER, MODES, finnUrl, inMode, parseSale, perSqm, saleOf } from "../lib/logic.js";
import { date, dateY, daysBetween, kr, mill, num, pct, plural, today } from "../lib/format.js";
import { Dialog, Ext, HomeImg, Level, SaveButton, facts } from "./ui.jsx";
import { Bargain, Questions, Relist, Street, Viewings, Vote } from "./Extras.jsx";
import { PriceStrip, TimeChart } from "./Charts.jsx";

// Finn har bydeler bare for Stavanger. Ellers brukes avstand (se scripts/fetch_data.py)
export const area = h => (h.sub === KOMMUNER[h.kom] ? "innenfor 3 km" : "i samme bydel");
const sqmFmt = v => `${num(v)} kr/m²`;

export function SaleField({ h, compact }) {
  const { sales, setSales } = useApp();
  const sale = saleOf(h, sales);
  const own = sales[h.id];
  const [text, setText] = useState("");
  const [edit, setEdit] = useState(false);
  const [msg, setMsg] = useState(null);
  const ask = h.lastPrice ?? h.price;
  const save = (e, force) => {
    e?.preventDefault();
    const r = parseSale(text, ask);
    if (r.error) return setMsg({ text: r.error });
    if (r.warn && !force) return setMsg({ text: `${r.warn} Stemmer ${kr(r.price)}?`, ok: true });
    setSales(s => ({ ...s, [h.id]: { price: r.price, added: today() } }));
    setEdit(false); setMsg(null); setText("");
  };
  if (sale && !edit) return <span className="salgspris"><b>{kr(sale.price)}</b>{sale.over != null && <small>{pct(sale.over, 1)} mot prisantydning</small>}{!compact && <small>{sale.source}</small>}<button type="button" className="lenke liten" onClick={() => { setText(own ? String(own.price) : ""); setEdit(true); }}>Endre</button></span>;
  if (compact && !edit) return <button type="button" className="lenke liten" onClick={() => setEdit(true)}>Legg inn</button>;
  return (
    <form className="salgsfelt" onSubmit={save}>
      <label>Salgspris<input value={text} inputMode="decimal" autoFocus={edit} placeholder="4 150 000" onChange={e => { setText(e.target.value); setMsg(null); }} /></label>
      <button className="knapp">Lagre</button>
      {own && <button type="button" className="lenke" onClick={() => { setSales(({ [h.id]: _, ...rest }) => rest); setEdit(false); }}>Fjern</button>}
      {msg && <p role="alert">{msg.text} {msg.ok && <button type="button" className="lenke" onClick={() => save(null, true)}>Ja, lagre</button>}</p>}
    </form>
  );
}

function Peers({ h }) {
  const { byId, open } = useApp();
  const list = (h.level?.ids || []).map(id => byId.get(id)).filter(Boolean);
  if (!list.length) return <p className="tom">Ingen boliger av samme type, størrelse og alder {area(h)}. Området utvides ikke, fordi det ville gjort sammenligningen misvisende.</p>;
  const sold = list.filter(p => p.status), active = list.filter(p => !p.status);
  const row = p => (
    <tr key={p.id}>
      <td><button type="button" className="lenke" onClick={() => open(p.id)}>{p.addr}</button></td>
      <td className="h">{num(p.sqm)}</td><td className="h">{p.year || "–"}</td>
      <td className="h">{kr(p.total)}</td><td className="h">{num(perSqm(p))}</td>
      <td>{p.status === "solgt" ? `Solgt ${date(p.soldDate)}` : p.status ? "Trukket eller utløpt" : "Til salgs"}</td>
      <td className="h">{p.status === "solgt" ? <SaleField h={p} compact /> : "–"}</td>
    </tr>);
  return (
    <>
      {h.level.med && <PriceStrip value={perSqm(h)} med={h.level.med} format={sqmFmt} peers={list.map(p => ({ id: p.id, v: perSqm(p), label: p.addr, sold: !!p.status }))} />}
      <div className="rulle"><table className="tabell"><thead><tr><th>Adresse</th><th className="h">m²</th><th className="h">Bygd</th><th className="h">Totalpris</th><th className="h">kr/m²</th><th>Status</th><th className="h">Salgspris</th></tr></thead><tbody>{sold.map(row)}{active.map(row)}</tbody></table></div>
      <p className="fotnote">Samme type {area(h)}, areal innenfor 20 % og byggeår innenfor 15 år. {h.level.n > list.length && `Viser ${list.length} av ${h.level.n}. `}Totalpris er siste prisantydning med fellesgjeld og omkostninger, ikke salgspris.</p>
    </>);
}

export default function Detail({ h }) {
  const { close, notes, setNotes, compare, setCompare, go } = useApp();
  const inCompare = compare.includes(h.id);
  const [copied, setCopied] = useState(false);
  const chart = useMemo(() => {
    const p = h.prices || [];
    if (!p.length) return null;
    const end = h.soldDate || h.seen || today(), labels = [], vals = [];
    for (let t = Date.parse(p[0][0]), e = Math.max(Date.parse(end), Date.parse(p.at(-1)[0])); t <= e; t += 864e5) {
      const d = new Date(t).toISOString().slice(0, 10);
      labels.push(d); vals.push(p.filter(x => x[0] <= d).at(-1)[1]);
    }
    return { labels, vals };
  }, [h]);
  const days = h.pub ? (h.soldDate ? h.days : daysBetween(h.pub, today())) : null;
  const rows = [
    ["Prisantydning", kr(h.price)], ["Fellesgjeld", h.debt ? `${kr(h.debt)}${h.debtEst ? " (anslått)" : ""}` : "Ingen oppgitt"], ["Totalpris", kr(h.total)], ["Felleskostnader", h.shared ? `${kr(h.shared)} per md.` : "–"],
    ["Pris per m²", sqmFmt(perSqm(h))], ["Boligtype", h.type], ["Eierform", h.own || "–"], ["Areal", `${num(h.sqm)} m²`], ["Soverom", h.bed ?? "–"], ["Byggeår", h.year || "–"], ["Etasje", h.floor ?? "–"], ["Energimerke", h.energy || "–"], ["Tomt", h.plot ? `${num(h.plot)} m²` : "–"], ["Megler", h.broker || "–"],
  ];
  const words = [...(h.strong || []), ...(h.light || []), ...(h.modern || [])];
  return (
    <Dialog label={h.addr} className="detalj" onClose={close}>
      <button type="button" className="lukk" onClick={close} aria-label="Lukk">×</button>
      <div className="detalj-bilde"><HomeImg h={h} /></div>
      <div className="detalj-hode">
        <p className="stikk">{h.sub === KOMMUNER[h.kom] ? h.sub : `${h.sub}, ${KOMMUNER[h.kom]}`}</p>
        <h2>{h.addr}</h2>
        <p className="ingress">{facts(h)}</p>
        <p className="detalj-pris"><strong>{kr(h.total)}</strong>{h.status === "solgt" ? <span className="nivaa solgt">Solgt {dateY(h.soldDate)}</span> : h.status ? <span className="nivaa ukjent">Annonsen er avsluttet</span> : <Level level={h.level} />}</p>
        {h.level?.med && <p>Medianen for {plural(h.level.n, "sammenlignbar bolig", "sammenlignbare boliger")} {area(h)} er {sqmFmt(h.level.med)}. Denne koster {sqmFmt(perSqm(h))}.</p>}
        <div className="knapper"><Ext h={h} /><SaveButton id={h.id} text />
          <button type="button" className="knapp lys" aria-pressed={inCompare} onClick={() => setCompare(c => (inCompare ? c.filter(x => x !== h.id) : [...c, h.id]))}>{inCompare ? "Fjern fra sammenligning" : "Sammenlign"}</button>
          {inCompare && compare.length > 1 && <button type="button" className="lenke" onClick={() => go("sammenlign")}>Se {compare.length} side om side</button>}</div>
        <Vote id={h.id} />
        <Viewings h={h} />
        <Relist h={h} />
      </div>

      {h.status === "solgt" && (
        <section><h3>Hva gikk den for?</h3>
          <p>Siste prisantydning var {kr(h.lastPrice)}{h.days != null && h.days >= 0 ? `, og boligen ble solgt etter ${plural(h.days, "dag", "dager")}` : ""}. Finn oppgir ikke salgsprisen i annonsen. Du finner den på Hjemla (krever innlogging), og i Finns Solgtkart.</p>
          <div className="knapper"><a className="knapp lys" href="https://www.hjemla.no/boligkart" target="_blank" rel="noreferrer">Hjemla ↗</a><a className="knapp lys" href="https://www.finn.no/realestate/browse.html" target="_blank" rel="noreferrer">Finn eiendom ↗</a>
            <button type="button" className="lenke" onClick={() => navigator.clipboard?.writeText(h.addr).then(() => setCopied(true))}>{copied ? "Adressen er kopiert" : "Kopier adressen"}</button></div>
          <SaleField h={h} />
        </section>)}

      <section><h3>{h.status ? "Lignende boliger" : "Mot lignende boliger i nærheten"}</h3><Peers h={h} /></section>

      <Bargain h={h} />

      <section><h3>Prishistorikk</h3>
        {chart && (h.prices.length > 1
          ? <TimeChart title="Prisantydning" step labels={chart.labels.map(date)} longLabels={chart.labels.map(dateY)} series={[{ id: "p", label: "Prisantydning", color: "var(--s1)", values: chart.vals }]} format={(v, ax) => (ax ? (v / 1e6).toLocaleString("nb-NO", { maximumFractionDigits: 2 }) : mill(v))} height={190} />
          : <p>Prisantydningen har vært {kr(h.prices[0][1])} siden vi så boligen første gang {dateY(h.first)}.</p>)}
        {days != null && days >= 0 && <p>Lagt ut {dateY(h.pub)}. {h.soldDate ? "" : `${plural(days, "dag", "dager")} på markedet.`}</p>}
      </section>

      <section><h3>Fakta</h3>
        <dl className="fakta">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <p>{Object.keys(MODES).filter(m => inMode(h, m)).map(m => <span key={m} className="merke">{MODES[m]}</span>)}{h.new && <span className="merke">Nybygg</span>}</p>
        {words.length > 0 && <p className="fotnote">Ord i annonsen som ligger til grunn: {words.join(", ")}.</p>}
        {h.fac?.length > 0 && <p className="fotnote">{h.fac.join(", ")}</p>}
      </section>

      <Street h={h} />
      {!h.status && <Questions key={h.id} h={h} />}

      <section><h3><label htmlFor="notat">Notat</label></h3><textarea id="notat" rows="3" value={notes[h.id] || ""} placeholder="Støy, utsikt, spørsmål til megler …" onChange={e => setNotes(s => ({ ...s, [h.id]: e.target.value }))} /><p className="fotnote">Lagres bare i denne nettleseren.</p></section>
    </Dialog>
  );
}
