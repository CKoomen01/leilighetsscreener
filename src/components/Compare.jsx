import { useState } from "react";
import { useApp } from "../lib/data.js";
import { KOMMUNER, lastCut, perSqm } from "../lib/logic.js";
import { bargaining, best, daysOut } from "../lib/more.js";
import { kr, num, pct, plural, today } from "../lib/format.js";
import { HomeImg, Level } from "./ui.jsx";
import { Vote, viewingText } from "./Extras.jsx";
import { ListTabs } from "./Saved.jsx";

// [navn, verdi, visning, retning]. Retning: -1 lavest er best, 1 høyest er best, 0 ikke bedre eller dårligere
const ROWS = [
  ["Totalpris", h => h.total, kr, -1],
  ["Pris per m²", h => perSqm(h), v => `${num(v)} kr`, -1],
  ["Mot lignende boliger", h => h.level?.lvl ? h.level.diff : null, (v, h) => <Level level={h.level} />, -1],
  ["Areal", h => h.sqm, v => `${num(v)} m²`, 1],
  ["Soverom", h => h.bed, num, 1],
  ["Byggeår", h => h.year, String, 1],
  ["Sist oppgradert", h => h.renYear, String, 1],
  ["Energimerke", h => (h.energy ? -"ABCDEFG".indexOf(h.energy) : null), (v, h) => h.energy, 1],
  ["Felleskostnader", h => h.shared, v => `${kr(v)} per md.`, -1],
  ["Fellesgjeld", h => h.debt ?? 0, v => (v ? kr(v) : "Ingen oppgitt"), -1],
  ["Etasje", h => h.floor, String, 0],
  ["Eierform", h => h.own, String, 0],
  ["Type", h => h.type, String, 0],
  ["Bydel", h => (h.sub === KOMMUNER[h.kom] ? h.sub : `${h.sub}, ${KOMMUNER[h.kom]}`), String, 0],
  ["Dager ute", h => (h.status ? null : daysOut(h, today())), num, 0],
  ["Satt ned", h => lastCut(h)?.drop, v => pct(v, 1), 0],
  ["Neste visning", h => h.viewing, viewingText, 0],
  ["Utstyr", h => h.fac?.join(", "), String, 0],
];

export default function Compare() {
  const { compare, setCompare, byId, saved, sold, open, go, notes } = useApp();
  const [diff, setDiff] = useState(false);
  const list = compare.map(id => byId.get(id)).filter(Boolean);
  const rest = saved.filter(id => byId.has(id) && !compare.includes(id));
  const rows = ROWS.map(([name, get, show, dir]) => { const vals = list.map(get); return { name, vals, show, top: best(vals, dir), same: new Set(vals.map(v => JSON.stringify(v ?? null))).size < 2 }; });
  return (
    <div className="side">
      <ListTabs at="sammenlign" />
      <h1 className="tittel">Side om side</h1>
      {!list.length ? <p className="ingress">Legg til så mange boliger du vil med knappen «Sammenlign» på en bolig.</p> : <p className="ingress">{plural(list.length, "bolig", "boliger")}. Den beste verdien i hver rad er merket.</p>}
      <div className="knapper">
        {rest.length > 0 && <button type="button" className="knapp" onClick={() => setCompare(c => [...c, ...rest])}>Legg til {plural(rest.length, "lagret bolig", "lagrede boliger")}</button>}
        <button type="button" className="knapp lys" onClick={() => go("boliger")}>Finn flere</button>
        {list.length > 0 && <button type="button" className="lenke" onClick={() => setCompare([])}>Tøm listen</button>}
        {list.length > 1 && <label className="bryter"><input type="checkbox" checked={diff} onChange={e => setDiff(e.target.checked)} /><span>Bare det som er ulikt</span></label>}
      </div>
      {list.length > 0 && (
        <div className="rulle"><table className="tabell side-om-side">
          <thead><tr><td />{list.map(h => <th key={h.id} scope="col"><div className="sammen-bilde"><HomeImg h={h} /><button type="button" aria-label={`Fjern ${h.addr}`} onClick={() => setCompare(c => c.filter(x => x !== h.id))}>×</button></div><button type="button" className="sammen-navn" onClick={() => open(h.id)}>{h.addr}</button>{h.status && <small className="dempet">{h.status === "solgt" ? "Solgt" : "Avsluttet"}</small>}</th>)}</tr></thead>
          <tbody>
            {rows.filter(r => !diff || !r.same).map(r => <tr key={r.name}><th scope="row">{r.name}</th>{r.vals.map((v, i) => <td key={list[i].id} className={r.top != null && v === r.top ? "best" : ""}>{v == null || v === "" ? "–" : r.show(v, list[i])}{r.top != null && v === r.top && <span className="sr"> (best)</span>}</td>)}</tr>)}
            <tr><th scope="row">Forhandlingsrom</th>{list.map(h => { const b = bargaining(h, sold, today()); return <td key={h.id}>{b ? { godt: "Godt", noe: "Noe", lite: "Lite" }[b.room] : "–"}</td>; })}</tr>
            <tr><th scope="row">Din mening</th>{list.map(h => <td key={h.id}><Vote id={h.id} /></td>)}</tr>
            {list.some(h => notes[h.id]) && <tr><th scope="row">Notat</th>{list.map(h => <td key={h.id}>{notes[h.id] || "–"}</td>)}</tr>}
          </tbody></table></div>)}
    </div>
  );
}
