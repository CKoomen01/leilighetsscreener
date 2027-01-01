import { useEffect, useMemo, useState } from "react";
import { useApp } from "../lib/data.js";
import { GRP, KOMMUNER, LEVEL, MODES, applyFilters, perSqm } from "../lib/logic.js";
import { NO_FILTER, START_FILTER } from "../lib/store.js";
import { date, kr, num, plural, today } from "../lib/format.js";
import { Choice, HomeCard, Level, SaveButton } from "./ui.jsx";
import MapView from "./MapView.jsx";

const SORT = [["billigst", "Mest under sammenlignbare"], ["pris", "Lavest totalpris"], ["kvm", "Lavest kr/m²"], ["nyest", "Nyest"], ["kutt", "Størst prisnedsettelse"], ["lengst", "Lengst på markedet"]];
const clean = f => JSON.stringify({ ...f, sort: "", q: "" });

export default function Homes({ map }) {
  const { homes, filters: f, setFilters, open, go } = useApp();
  const [n, setN] = useState(24);
  const [view, setView] = useState("bilder");
  const set = patch => setFilters(s => ({ ...s, ...patch }));
  const list = useMemo(() => applyFilters(homes, f, today()), [homes, f]);
  useEffect(() => setN(24), [f]);
  const subs = useMemo(() => {
    const c = new Map();
    for (const h of homes) if (!f.kom.length || f.kom.includes(h.kom)) { const k = `${h.kom}|${h.sub}`; c.set(k, (c.get(k) || 0) + 1); }
    return [...c].sort((a, b) => a[0].localeCompare(b[0], "nb"));
  }, [homes, f.kom]);
  const isStart = clean(f) === clean(START_FILTER);

  return (
    <div className="side">
      <form className="sok" onSubmit={e => e.preventDefault()}>
        <div className="sok-topp">
          <h1>{map ? "På kartet" : "Hvor vil dere bo?"}</h1>
          <label className="bryter"><input type="checkbox" checked={isStart} onChange={() => setFilters({ ...(isStart ? NO_FILTER : START_FILTER), sort: f.sort })} /><span>Startfilter: 1–2 soverom, minst 50 m²</span></label>
        </div>
        <Choice label="Kommune" multi all="Alle" options={Object.entries(KOMMUNER)} value={f.kom} onChange={kom => set({ kom, sub: f.sub.filter(s => !kom.length || kom.includes(s.split("|")[0])) })} />
        <Choice label="Soverom" multi all="Alle" options={[[1, "1"], [2, "2"], [3, "3 eller flere"]]} value={f.bed} onChange={bed => set({ bed })} />
        <Choice label="Type" multi all="Alle" options={Object.entries(GRP)} value={f.grp} onChange={grp => set({ grp })} />
        <Choice label="Prisnivå" all="Alle" options={Object.entries(LEVEL)} value={f.level} onChange={level => set({ level })} />
        <details className="flere" open={!!(f.sub.length || f.mode || f.maxPrice || f.q || f.onlyNew || f.onlyCut) || undefined}>
          <summary>Flere valg</summary>
          <Choice label="Egner seg som" all="Alt" options={Object.entries(MODES)} value={f.mode} onChange={mode => set({ mode })} />
          <div className="rad felter">
            <label>Bydel<select value="" onChange={e => e.target.value && set({ sub: [...new Set([...f.sub, e.target.value])] })}><option value="">Legg til bydel</option>{subs.map(([k, c]) => <option key={k} value={k}>{k.split("|")[1]} ({c})</option>)}</select></label>
            <label>Minst m²<input inputMode="numeric" value={f.minSqm || ""} placeholder="ingen" onChange={e => set({ minSqm: +e.target.value.replace(/\D/g, "") })} /></label>
            <label>Maks totalpris<input inputMode="numeric" value={f.maxPrice ? num(f.maxPrice) : ""} placeholder="ingen grense" onChange={e => set({ maxPrice: +e.target.value.replace(/\D/g, "") })} /></label>
            <label>Adresse eller bydel<input type="search" value={f.q} placeholder="Hinna, Lervig …" onChange={e => set({ q: e.target.value })} /></label>
          </div>
          {f.sub.length > 0 && <div className="valg brikker">{f.sub.map(s => <button type="button" key={s} aria-pressed="true" aria-label={`Fjern ${s.split("|")[1]}`} onClick={() => set({ sub: f.sub.filter(x => x !== s) })}>{s.split("|")[1]} ×</button>)}</div>}
          <div className="brytere">
            <label className="bryter"><input type="checkbox" checked={f.onlyNew} onChange={e => set({ onlyNew: e.target.checked })} /><span>Lagt ut siste sju dager</span></label>
            <label className="bryter"><input type="checkbox" checked={f.onlyCut} onChange={e => set({ onlyCut: e.target.checked })} /><span>Satt ned i pris</span></label>
          </div>
        </details>
      </form>

      <section className="resultater" aria-live="polite">
        <header className="res-topp">
          <h2><b>{num(list.length)}</b> {list.length === 1 ? "bolig" : "boliger"}</h2>
          <div className="res-valg">
            {!map && <label className="sorter">Sorter<select value={f.sort} onChange={e => set({ sort: e.target.value })}>{SORT.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>}
            <div className="visning" role="group" aria-label="Vis som">
              {[["bilder", "Bilder"], ["tabell", "Tabell"]].map(([v, t]) => <button key={v} type="button" aria-pressed={!map && view === v} onClick={() => { setView(v); if (map) go("boliger"); }}>{t}</button>)}
              <button type="button" aria-pressed={!!map} onClick={() => go("kart")}>Kart</button>
            </div>
          </div>
        </header>
        {!list.length && <p className="tom">Ingen boliger passer med alle valgene. <button type="button" className="lenke" onClick={() => setFilters(START_FILTER)}>Gå tilbake til startfilteret</button></p>}
        {map ? <MapView items={list} />
          : view === "bilder" ? <ol className="kortliste">{list.slice(0, n).map((h, i) => <HomeCard key={h.id} h={h} no={i + 1} />)}</ol>
          : <div className="rulle"><table className="tabell boligtabell"><thead><tr><th>Adresse</th><th>Bydel</th><th>Type</th><th className="h">m²</th><th className="h">Sov</th><th className="h">Totalpris</th><th className="h">kr/m²</th><th>Prisnivå</th><th className="h">Lagt ut</th><th /></tr></thead>
              <tbody>{list.slice(0, n * 3).map(h => <tr key={h.id}><td><button type="button" className="lenke" onClick={() => open(h.id)}>{h.addr}</button></td><td>{h.sub}</td><td>{h.type}</td><td className="h">{num(h.sqm)}</td><td className="h">{h.bed ?? "–"}</td><td className="h">{kr(h.total)}</td><td className="h">{num(perSqm(h))}</td><td><Level level={h.level} /></td><td className="h">{date(h.pub)}</td><td><SaveButton id={h.id} /></td></tr>)}</tbody></table></div>}
        {!map && list.length > (view === "tabell" ? n * 3 : n) && <button type="button" className="knapp midt" onClick={() => setN(x => x + 24)}>Vis flere av {plural(list.length, "bolig", "boliger")}</button>}
      </section>
    </div>
  );
}
