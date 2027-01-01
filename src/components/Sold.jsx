import { useMemo, useState } from "react";
import { useApp } from "../lib/data.js";
import { GRP, KOMMUNER, median, perSqm, saleOf } from "../lib/logic.js";
import { dateY, kr, num, pct } from "../lib/format.js";
import { Choice } from "./ui.jsx";
import { SaleField } from "./Detail.jsx";

export default function Sold() {
  const { sold, sales, open } = useApp();
  const [f, setF] = useState({ kom: [], grp: "", bed: [1, 2], min: 50, q: "", sort: "dato", known: false });
  const [n, setN] = useState(50);
  const set = p => { setF(s => ({ ...s, ...p })); setN(50); };
  const list = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    const l = (sold || []).filter(h => h.status === "solgt" && (!f.kom.length || f.kom.includes(h.kom)) && (!f.grp || h.grp === f.grp) && (!f.bed.length || f.bed.some(b => (b === 3 ? h.bed >= 3 : h.bed === b))) && h.sqm >= f.min && (!f.known || saleOf(h, sales)) && (!q || `${h.addr} ${h.sub}`.toLowerCase().includes(q)));
    const by = { dato: h => -Date.parse(h.soldDate), raskest: h => (h.days >= 0 ? h.days : 1e9), kvm: h => perSqm(h) ?? 1e9, pris: h => h.lastPrice }[f.sort];
    return l.sort((a, b) => by(a) - by(b));
  }, [sold, f, sales]);
  const days = median(list.map(h => h.days).filter(d => d >= 0));
  const overs = list.map(h => saleOf(h, sales)?.over).filter(v => v != null);
  const cut = list.filter(h => h.lastPrice < h.firstPrice).length;
  return (
    <div className="side">
      <h1 className="tittel">Solgt</h1>
      <p className="ingress">Finn viser at boligen er solgt og når, men ikke for hvor mye. Salgsprisen kan du legge inn selv når du har funnet den.</p>
      <div className="sok">
        <Choice label="Kommune" multi all="Alle" options={Object.entries(KOMMUNER)} value={f.kom} onChange={kom => set({ kom })} />
        <Choice label="Type" all="Alle" options={Object.entries(GRP)} value={f.grp} onChange={grp => set({ grp })} />
        <Choice label="Soverom" multi all="Alle" options={[[1, "1"], [2, "2"], [3, "3 eller flere"]]} value={f.bed} onChange={bed => set({ bed })} />
        <div className="rad felter">
          <label>Minst m²<input inputMode="numeric" value={f.min || ""} placeholder="ingen" onChange={e => set({ min: +e.target.value.replace(/\D/g, "") })} /></label>
          <label>Adresse eller bydel<input type="search" value={f.q} onChange={e => set({ q: e.target.value })} /></label>
          <label>Sorter<select value={f.sort} onChange={e => set({ sort: e.target.value })}><option value="dato">Sist solgt</option><option value="raskest">Raskest solgt</option><option value="kvm">Lavest kr/m²</option><option value="pris">Lavest pris</option></select></label>
          <label className="bryter"><input type="checkbox" checked={f.known} onChange={e => set({ known: e.target.checked })} /><span>Bare med kjent salgspris</span></label>
        </div>
      </div>
      <section className="puls tall">
        <div><b>{num(list.length)}</b><span>solgt siden loggen startet</span></div>
        <div><b>{days == null ? "–" : num(days)}</b><span>dager til salg, median</span></div>
        <div><b>{list.length ? pct(cut / list.length).replace("+", "") : "–"}</b><span>ble satt ned før de ble solgt</span></div>
        <div><b>{overs.length ? pct(median(overs), 1) : "–"}</b><span>{overs.length ? `mot prisantydning, median av ${overs.length} kjente salgspriser` : "mot prisantydning. Ingen salgspriser lagt inn ennå"}</span></div>
      </section>
      <div className="rulle"><table className="tabell boligtabell"><thead><tr><th>Adresse</th><th>Bydel</th><th className="h">m²</th><th className="h">Sov</th><th className="h">Solgt</th><th className="h">Dager</th><th className="h">Første pris</th><th className="h">Siste pris</th><th className="h">Salgspris</th></tr></thead>
        <tbody>{list.slice(0, n).map(h => <tr key={h.id}><td><button type="button" className="lenke" onClick={() => open(h.id)}>{h.addr}</button></td><td>{h.sub}</td><td className="h">{num(h.sqm)}</td><td className="h">{h.bed ?? "–"}</td><td className="h">{dateY(h.soldDate)}</td><td className="h">{h.days >= 0 ? num(h.days) : "–"}</td><td className="h">{kr(h.firstPrice)}</td><td className="h">{kr(h.lastPrice)}</td><td className="h"><SaleField h={h} compact /></td></tr>)}</tbody></table></div>
      {!list.length && <p className="tom">{sold ? "Ingen solgte boliger passer med valgene." : "Henter solgte boliger …"}</p>}
      {list.length > n && <button type="button" className="knapp midt" onClick={() => setN(x => x + 100)}>Vis flere</button>}
    </div>
  );
}
