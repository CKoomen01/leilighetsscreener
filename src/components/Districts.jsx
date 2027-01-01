import { useMemo, useState } from "react";
import { useApp } from "../lib/data.js";
import { GRP, KOMMUNER, median, perSqm } from "../lib/logic.js";
import { NO_FILTER } from "../lib/store.js";
import { daysBetween, num, today } from "../lib/format.js";
import { Choice, Photo } from "./ui.jsx";
import Budget from "./Budget.jsx";
import { photoFor } from "./Front.jsx";

const COLS = [["name", "Bydel"], ["n", "Til salgs"], ["sqm", "kr/m²"], ["cheap", "Billige nå"], ["sold", "Solgt 90 dager"], ["days", "Dager til salg"]];

export default function Districts() {
  const { homes, sold, setFilters, go } = useApp();
  const [grp, setGrp] = useState("leil");
  const [sort, setSort] = useState(["sqm", 1]);
  const rows = useMemo(() => {
    const m = new Map(), now = today();
    const at = h => { const k = `${h.kom}|${h.sub}`; if (!m.has(k)) m.set(k, { key: k, kom: h.kom, sub: h.sub, name: h.sub, a: [], s: [] }); return m.get(k); };
    for (const h of homes) if (!grp || h.grp === grp) at(h).a.push(h);
    for (const h of sold || []) if ((!grp || h.grp === grp) && h.status === "solgt" && daysBetween(h.soldDate, now) <= 90) at(h).s.push(h);
    return [...m.values()].map(r => {
      const used = r.a.filter(h => !h.new), d = r.s.map(h => h.days).filter(v => v != null && v >= 0);
      return { ...r, n: r.a.length, sqm: used.length >= 5 ? median(used.map(perSqm)) : null, cheap: r.a.filter(h => h.level?.lvl === "billig").length, sold: r.s.length, days: d.length >= 5 ? median(d) : null };
    });
  }, [homes, sold, grp]);
  const [k, dir] = sort;
  const list = [...rows].sort((a, b) => (k === "name" ? a.name.localeCompare(b.name, "nb") * dir : a[k] == null ? 1 : b[k] == null ? -1 : (a[k] - b[k]) * dir));
  const max = Math.max(1, ...rows.map(r => r.sqm || 0));
  const show = r => { setFilters({ ...NO_FILTER, kom: [r.kom], sub: [r.key], grp: grp ? [grp] : [] }); go("boliger"); };
  const pictured = list.filter(r => r.n && photoFor(r)).filter((r, i, a) => a.findIndex(x => photoFor(x) === photoFor(r)) === i);
  pictured.length = Math.min(6, pictured.length - (pictured.length % 3)); // bare hele rader
  return (
    <div className="side">
      <h1 className="tittel">Bydelene</h1>
      <p className="ingress">Median pris per m² for brukte boliger som ligger ute nå, regnet av totalprisen.</p>
      <Choice label="Type" options={Object.entries(GRP)} all="Alle" value={grp} onChange={setGrp} />
      {pictured.length > 2 && <div className="steder tre">{pictured.map(r => <button type="button" className="sted" key={r.key} onClick={() => show(r)}><Photo id={photoFor(r)} credit={false} /><span><strong>{r.name.replaceAll("/", "/\u200b")}</strong><small>{num(r.n)} til salgs{r.sqm ? ` · ${num(r.sqm)} kr/m²` : ""}</small></span></button>)}</div>}
      <div className="rulle"><table className="tabell"><thead><tr>{COLS.map(([c, t]) => <th key={c} className={c === "name" ? "" : "h"} aria-sort={k === c ? (dir > 0 ? "ascending" : "descending") : undefined}><button type="button" onClick={() => setSort([c, k === c ? -dir : 1])}>{t}{k === c ? (dir > 0 ? " ↑" : " ↓") : ""}</button></th>)}</tr></thead>
        <tbody>{list.map(r => (
          <tr key={r.key}><td><button type="button" className="lenke" onClick={() => show(r)}>{r.name}</button>{r.name !== KOMMUNER[r.kom] && <small className="dempet"> {KOMMUNER[r.kom]}</small>}</td><td className="h">{num(r.n)}</td>
            <td className="h soyle">{r.sqm && <i style={{ width: `${(r.sqm / max) * 46}%` }} />}<span>{num(r.sqm)}</span></td><td className="h">{num(r.cheap)}</td><td className="h">{num(r.sold)}</td><td className="h">{num(r.days)}</td></tr>))}</tbody></table></div>
      <p className="fotnote">Pris og dager til salg vises bare når minst fem boliger ligger bak tallet.</p>
      <Budget grp={grp} />
    </div>
  );
}
