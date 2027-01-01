import { useMemo } from "react";
import { useApp } from "../lib/data.js";
import { KOMMUNER, applyFilters, lastCut, median, perSqm, saleOf } from "../lib/logic.js";
import { NO_FILTER, START_FILTER } from "../lib/store.js";
import { date, daysBetween, kr, mill, num, pct, pctAbs, plural, today } from "../lib/format.js";
import { latestIssue } from "../lib/more.js";
import { area } from "./Detail.jsx";
import { HomeRow, Photo, bilder, facts } from "./ui.jsx";

// Finn-bydel → bilde. Uten treff brukes et av forsidebildene.
const SUB_PHOTO = [[/hillevåg|åsen/i, "hillevag"], [/stavanger øst/i, "stavanger-ost"], [/storhaug/i, "storhaug"], [/hinna/i, "hinna"], [/hundvåg/i, "hundvag"], [/madla|hafrsfjord/i, "madla"], [/sentrum\/vestre/i, "sentrum"], [/tasta/i, "tasta"], [/eiganes/i, "eiganes"], [/våland/i, "vaaland"], [/ullandhaug/i, "ullandhaug"], [/gausel/i, "gausel"], [/rennesøy/i, "rennesoy"], [/finnøy/i, "finnoy"], [/sandnes sentrum|sentrum.*trones/i, "sandnes-sentrum"], [/riska/i, "riska"], [/ganddal/i, "ganddal"], [/lura/i, "lura"], [/hana/i, "hana"], [/figgjo/i, "figgjo"]];
const HERO = { stavanger: ["forside1", "forside2", "forside3"], sandnes: ["forside5"], sola: ["forside4"], randaberg: ["forside6"] };
export const photoFor = h => {
  const hit = SUB_PHOTO.find(([re]) => re.test(h.sub || ""));
  return hit && bilder[hit[1]] ? hit[1] : null;
};

export default function Front() {
  const { homes, sold, meta, sales, open, go, setFilters } = useApp();
  const now = today();
  const pool = useMemo(() => applyFilters(homes, START_FILTER, now), [homes, now]);
  const cheap = pool.filter(h => h.level?.lvl === "billig" && !h.new);
  // Avvik på over 35 % skyldes oftest feil areal eller stort oppussingsbehov, så de får ikke forsiden
  const lead = cheap.find(h => h.level.diff > -0.35 && h.level.n >= 5 && h.img) || cheap[0];
  const cuts = applyFilters(pool, { ...NO_FILTER, onlyCut: true }, now).filter(h => daysBetween(lastCut(h).date, now) <= 30).slice(0, 6);
  const fresh = pool.filter(h => h.pub && daysBetween(h.pub, now) <= 7);
  const sold30 = (sold || []).filter(h => h.status === "solgt" && h.soldDate && daysBetween(h.soldDate, now) <= 30);
  const recent = [...(sold || [])].filter(h => h.status === "solgt" && h.sqm >= 50 && [1, 2].includes(h.bed)).sort((a, b) => (a.soldDate < b.soldDate ? 1 : -1)).slice(0, 6);
  // Bildet skal vise kommunen boligen ligger i
  const heroes = HERO[lead?.kom || "stavanger"].filter(k => bilder[k]);
  const hero = (lead && photoFor(lead)) || heroes[new Date().getDate() % heroes.length];
  const show = f => { setFilters({ ...START_FILTER, ...f }); go("boliger"); };

  return (
    <>
      <section className="forside">
        <Photo id={hero} className="forside-bilde" eager />
        {lead && (
          <div className="forside-tekst">
            <p className="stikk">Mest under prisen i området nå</p>
            <h1><button type="button" onClick={() => open(lead.id)}>{lead.local || lead.sub.split("/")[0]}</button></h1>
            <p className="ingress">{lead.addr.split(",")[0]} er priset {pctAbs(lead.level.diff)} under {plural(lead.level.n, "lignende bolig", "lignende boliger")} {area(lead)}.</p>
            <p className="forside-pris">{kr(lead.total)} <small>{facts(lead)}</small></p>
            <button type="button" className="knapp gul" onClick={() => open(lead.id)}>Se boligen →</button>
          </div>)}
      </section>

      <div className="side">
        <section className="puls" aria-label="Markedet nå">
          <button type="button" onClick={() => show({})}><b>{num(pool.length)}</b><span>til salgs med 1–2 soverom og minst 50 m²</span></button>
          <button type="button" onClick={() => show({ onlyNew: true, sort: "nyest" })}><b>{num(fresh.length)}</b><span>av dem lagt ut siste sju dager</span></button>
          <button type="button" onClick={() => show({ onlyCut: true, sort: "kutt" })}><b>{num(pool.filter(lastCut).length)}</b><span>av dem satt ned i pris</span></button>
          <button type="button" onClick={() => go("solgt")}><b>{num(sold30.length)}</b><span>solgt siste 30 dager, alle størrelser</span></button>
        </section>

        <section className="seksjon to-spalter">
          <div>
            <header className="seksjon-topp"><h2>Billigst mot naboene</h2><button type="button" className="lenke" onClick={() => show({ level: "billig" })}>Se alle</button></header>
            {cheap.length > 1 ? <ol className="rekker">{cheap.filter(h => h !== lead).slice(0, 6).map((h, i) => <HomeRow key={h.id} h={h} no={i + 1} />)}</ol> : <p className="tom">Ingen flere boliger i startfilteret er tydelig billigere enn de sammenlignbare.</p>}
          </div>
          <div>
            <header className="seksjon-topp"><h2>Satt ned i pris</h2><button type="button" className="lenke" onClick={() => show({ onlyCut: true, sort: "kutt" })}>Se alle</button></header>
            {cuts.length ? <ol className="rekker">{cuts.map((h, i) => { const c = lastCut(h); return <HomeRow key={h.id} h={h} no={i + 1} right={<><b>{pct(c.drop, 1)}</b><small>{mill(c.to)}</small></>} />; })}</ol> : <p className="tom">Ingen prisnedsettelser siste 30 dager.</p>}
          </div>
        </section>

        <button type="button" className="ukeslenke" onClick={() => go("ukens")}><strong>Ukens utgave</strong><span>Funn, prisavslag og salg i uken frem til {date(latestIssue(now))} →</span></button>

        <section className="seksjon">
          <header className="seksjon-topp"><h2>Fire kommuner</h2><button type="button" className="lenke" onClick={() => go("bydeler")}>Sammenlign bydelene</button></header>
          <div className="steder">
            {Object.entries(KOMMUNER).map(([id, name]) => {
              const all = homes.filter(h => h.kom === id), leil = all.filter(h => h.grp === "leil" && !h.new);
              return (
                <button type="button" key={id} className={`sted ${id}`} onClick={() => show({ kom: [id] })}>
                  <Photo id={id} credit={false} />
                  <span><strong>{name}</strong><small>{num(all.length)} til salgs{leil.length >= 5 && ` · leiligheter ${num(median(leil.map(perSqm)))} kr/m²`}</small></span>
                </button>);
            })}
          </div>
        </section>

        {recent.length > 0 && (
          <section className="seksjon">
            <header className="seksjon-topp"><h2>Nettopp solgt</h2><button type="button" className="lenke" onClick={() => go("solgt")}>Se alle solgte</button></header>
            <ol className="rekker spalter">{recent.map((h, i) => { const s = saleOf(h, sales); return <HomeRow key={h.id} h={h} no={i + 1} right={<><b>{mill(s ? s.price : h.lastPrice)}</b><small>{s ? "salgspris" : "siste prisantydning"} · {date(h.soldDate)}{h.days != null && h.days >= 0 ? ` · ${plural(h.days, "dag", "dager")}` : ""}</small></>} />; })}</ol>
          </section>)}
        {meta?.stale && <p className="varsel">Siste innhenting feilet. Tallene er fra {date(meta.lastOk)}.</p>}
      </div>
    </>
  );
}
