import { useMemo, useState } from "react";
import { useApp } from "../lib/data.js";
import { GRP, KOMMUNER, median, weekly } from "../lib/logic.js";
import { date, dateY, num, pct } from "../lib/format.js";
import { Choice } from "./ui.jsx";
import Season from "./Season.jsx";
import { TimeChart } from "./Charts.jsx";

const COLOR = { stavanger: "var(--s1)", sandnes: "var(--s2)", sola: "var(--s3)", randaberg: "var(--s4)" };
const NR = { stavanger: "1103", sandnes: "1108", sola: "1124", randaberg: "1127" };
const SSB_TYPE = { ene: "01", smahus: "02", leil: "03" };
const compact = (v, ax) => (ax ? num(v) : `${num(v)} kr/m²`);

export default function Trends() {
  const { trends, market, meta, sold, homes } = useApp();
  const [kom, setKom] = useState(["stavanger"]);
  const [grp, setGrp] = useState("leil");
  const [sub, setSub] = useState("");
  const [range, setRange] = useState(0);
  const koms = kom.length ? kom : Object.keys(KOMMUNER);
  const one = koms.length === 1 ? koms[0] : null;
  const subs = useMemo(() => (one ? [...new Set([...homes, ...(sold || [])].filter(h => h.kom === one).map(h => h.sub))].filter(s => s !== KOMMUNER[one]).sort((a, b) => a.localeCompare(b, "nb")) : []), [homes, sold, one]);

  const t = trends || { dates: [], series: {} };
  const from = range ? Math.max(0, t.dates.length - range) : 0;
  const dates = t.dates.slice(from);
  const pick = (k, f) => (t.series[`${k}|${(one && sub) || "*"}|${grp || "*"}`]?.[f] || []).slice(from);
  const lines = f => koms.map(k => ({ id: k, label: one && sub ? sub : KOMMUNER[k], color: COLOR[k], values: pick(k, f) }));
  const wk = (k, f) => weekly(dates, pick(k, f));
  const weeks = dates.length ? weekly(dates, dates.map(() => 0)).map(w => w.week) : [];
  const bars = f => koms.map(k => ({ id: k, label: KOMMUNER[k], color: COLOR[k], values: wk(k, f).map(w => w.value) }));
  const wl = { labels: weeks.map(date), longLabels: weeks.map(w => `Uken fra ${dateY(w)}`) };

  const months = useMemo(() => {
    const m = new Map();
    for (const h of sold || []) {
      if (h.status !== "solgt" || h.days == null || h.days < 0 || !koms.includes(h.kom) || (grp && h.grp !== grp) || (one && sub && h.sub !== sub) || h.new) continue;
      const q = h.soldDate.slice(0, 7);
      if (!m.has(q)) m.set(q, {});
      (m.get(q)[h.kom] ||= []).push(h.days);
    }
    return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }, [sold, kom, grp, sub]);
  const mName = q => new Date(`${q}-15T00:00:00Z`).toLocaleDateString("nb-NO", { month: "short", year: "numeric" });

  const ssb = k => Object.fromEntries(market?.sqmSSB?.[NR[k]]?.[SSB_TYPE[grp || "leil"]] || []);
  const perKom = Object.fromEntries(koms.map(k => [k, ssb(k)]));
  const years = [...new Set(koms.flatMap(k => Object.keys(perKom[k])))].sort();
  const firstLast = one && years.length > 1 && perKom[one][years[0]] ? perKom[one][years.at(-1)] / perKom[one][years[0]] - 1 : null;
  const idx = market?.priceIndex || {};
  const IDX = [["002", "Stavanger", "var(--s1)"], ["008", "Agder og Rogaland utenom Stavanger", "var(--s2)"], ["TOTAL", "Hele landet", "var(--graa)"]];
  const quarters = [...new Set(IDX.flatMap(([r]) => (idx[r] || []).map(x => x[0])))].sort();
  const mort = market?.mortgage || [];

  return (
    <div className="side">
      <h1 className="tittel">Prisutvikling</h1>
      <p className="ingress">Øverst vår egen logg, dag for dag. Under den SSBs tall for faktiske salg, så langt tilbake som de finnes.</p>
      <div className="sok">
        <Choice label="Kommune" multi all="Alle fire" options={Object.entries(KOMMUNER)} value={kom} onChange={v => { setKom(v); setSub(""); }} />
        <Choice label="Type" all="Alle" options={Object.entries(GRP)} value={grp} onChange={setGrp} />
        <Choice label="Periode" options={[[30, "30 dager"], [90, "90 dager"], [0, "Alt"]]} value={range} onChange={setRange} />
        {subs.length > 0 && <div className="rad felter"><label>Bydel<select value={sub} onChange={e => setSub(e.target.value)}><option value="">Hele {KOMMUNER[one]}</option>{subs.map(s => <option key={s}>{s}</option>)}</select></label></div>}
      </div>
      <p className="fotnote">Loggen starter {(meta?.kommuner || []).map(k => `${dateY(k.since)} for ${k.name}`).join(", ")}.{meta?.gaps?.length ? ` Innhentingen sto stille ${meta.gaps.map(g => `${date(g[0])}–${dateY(g[1])}`).join(" og ")}, og de dagene er grå i grafene.` : ""}</p>

      <div className="grafer">
        <TimeChart title="Pris per m²" note="Median av totalpris for brukte boliger til salgs. Endres også når utvalget av boliger endres." labels={dates.map(date)} longLabels={dates.map(dateY)} series={lines("sqm")} format={compact} gapLabel="ingen data" />
        <TimeChart title="Boliger til salgs" labels={dates.map(date)} longLabels={dates.map(dateY)} series={lines("n")} format={v => num(v)} zero gapLabel="ingen data" />
        <TimeChart title="Lagt ut per uke" bars {...wl} series={bars("new")} format={v => num(v)} gapLabel="ingen data" />
        <TimeChart title="Solgt per uke" note="Etter salgsdatoen Finn oppgir." bars {...wl} series={bars("sold")} format={v => num(v)} gapLabel="ingen data" />
        <TimeChart title="Satt ned i pris per uke" bars {...wl} series={bars("cuts")} format={v => num(v)} gapLabel="ingen data" />
        <TimeChart title="Dager fra annonse til salg" note="Median per måned, brukte boliger. Vises når minst fem ble solgt." bars labels={months.map(([q]) => mName(q))} series={koms.map(k => ({ id: k, label: KOMMUNER[k], color: COLOR[k], values: months.map(([, v]) => (v[k]?.length >= 5 ? median(v[k]) : null)) }))} format={v => num(v)} />
      </div>

      <Season koms={koms} grp={grp} />

      <header className="seksjon-topp seksjon"><h2>De lange linjene</h2></header>
      <div className="grafer">
        <TimeChart title={`Solgte ${{ ene: "eneboliger", smahus: "småhus" }[grp] || "blokkleiligheter"}, kr per m²`} note={`Gjennomsnitt per år for selveierboliger, SSB tabell 06035.${firstLast ? ` ${KOMMUNER[one]}: ${pct(firstLast)} fra ${years[0]} til ${years.at(-1)}.` : ""}`} labels={years} series={koms.map(k => ({ id: k, label: KOMMUNER[k], color: COLOR[k], values: years.map(y => perKom[k][y] ?? null) }))} format={compact} />
        <TimeChart title="Prisindeks for brukte boliger" note="Per kvartal, SSB tabell 07221." labels={quarters.map(q => q.slice(0, 4))} longLabels={quarters.map(q => q.replace("K", ", kvartal "))} series={IDX.map(([r, label, color]) => { const m = Object.fromEntries(idx[r] || []); return { id: r, label, color, values: quarters.map(q => m[q] ?? null) }; })} format={v => num(v)} />
        <TimeChart title="Rente på nye boliglån" note="Månedlig snitt, SSB tabell 10748." labels={mort.map(x => x[0].slice(0, 4))} longLabels={mort.map(x => x[0].replace("M", "-"))} series={[{ id: "r", label: "Rente", color: "var(--s1)", values: mort.map(x => x[1]) }]} format={v => `${v.toLocaleString("nb-NO", { maximumFractionDigits: 2 })} %`} />
      </div>
    </div>
  );
}
