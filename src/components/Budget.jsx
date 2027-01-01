import { useState } from "react";
import { useApp } from "../lib/data.js";
import { KOMMUNER } from "../lib/logic.js";
import { forBudget } from "../lib/more.js";
import { NO_FILTER, budgetStore, useStore } from "../lib/store.js";
import { mill, num, today } from "../lib/format.js";

export default function Budget({ grp }) {
  const { homes, sold, setFilters, go } = useApp();
  const [budget, setBudget] = useStore(budgetStore);
  const [text, setText] = useState(null);
  const rows = forBudget(homes, sold, budget, grp, today()), max = Math.max(1, ...rows.map(r => r.sqm));
  const set = v => setBudget(Math.min(3e7, Math.max(1e6, v)));
  return (
    <section className="seksjon"><header className="seksjon-topp"><h2>Hva får vi for pengene?</h2></header>
      <p>Typisk bolig i hver bydel når totalprisen er mellom {mill(budget * 0.85)} og {mill(budget)}</p>
      <div className="budsjett"><input type="range" min="2000000" max="12000000" step="100000" value={budget} aria-label="Beløp" onChange={e => { setText(null); set(+e.target.value); }} />
        <label>Beløp<input inputMode="numeric" value={text ?? num(budget)} onChange={e => setText(e.target.value)} onBlur={() => { const v = +String(text ?? "").replace(/\D/g, ""); if (v) set(v < 1000 ? v * 1e6 : v); setText(null); }} onKeyDown={e => e.key === "Enter" && e.currentTarget.blur()} /></label></div>
      {!rows.length ? <p className="tom">Ingen bydeler har minst tre brukte boliger i denne prisklassen.</p> : (
        <div className="rulle"><table className="tabell"><thead><tr><th>Bydel</th><th className="h">Typisk areal</th><th className="h">Soverom</th><th className="h">Byggeår</th><th className="h">Boliger bak tallet</th><th className="h">Til salgs nå</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.key}><td>{r.now ? <button type="button" className="lenke" onClick={() => { setFilters({ ...NO_FILTER, kom: [r.kom], sub: [r.key], grp: grp ? [grp] : [], maxPrice: budget, sort: "pris" }); go("boliger"); }}>{r.sub}</button> : r.sub}{r.sub !== KOMMUNER[r.kom] && <small className="dempet"> {KOMMUNER[r.kom]}</small>}</td><td className="h soyle"><i style={{ width: `${(r.sqm / max) * 46}%` }} /><span>{num(r.sqm)} m²</span></td><td className="h">{num(r.bed)}</td><td className="h">{r.year ? Math.round(r.year) : "–"}</td><td className="h">{num(r.n)}</td><td className="h">{num(r.now)}</td></tr>)}</tbody></table></div>)}
      <p className="fotnote">Medianer for brukte boliger til salgs nå eller solgt siste 90 dager, etter prisantydning. Bydeler med under tre boliger vises ikke.</p>
    </section>);
}
