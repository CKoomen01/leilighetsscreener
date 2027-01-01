import { useState } from "react";
import { useApp } from "../lib/data.js";
import { applyFilters, finnUrl } from "../lib/logic.js";
import { MIN_GAP, toIcs, viewingPlan } from "../lib/more.js";
import { START_FILTER } from "../lib/store.js";
import { addDays, date, kr, plural, today } from "../lib/format.js";
import { Choice, HomeImg, facts } from "./ui.jsx";
import { ListTabs } from "./Saved.jsx";

const dayName = d => new Date(`${d}T00:00:00Z`).toLocaleDateString("nb-NO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
function download(items) {
  const url = URL.createObjectURL(new Blob([toIcs(items, finnUrl)], { type: "text/calendar;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: items.length === 1 ? `visning-${items[0].h.id}.ics` : "visninger.ics" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Plan() {
  const { homes, saved, open, partner } = useApp();
  const mine = homes.filter(h => saved.includes(h.id) || partner?.saved.includes(h.id));
  const [which, setWhich] = useState(mine.length ? "lagret" : "start");
  const base = which === "lagret" ? mine : applyFilters(homes, START_FILTER, today());
  const { list, weeks } = viewingPlan(base);
  const without = mine.filter(h => !list.some(v => v.h.id === h.id));
  return (
    <div className="side">
      <ListTabs at="visninger" />
      <h1 className="tittel">Visninger</h1>
      <p className="ingress">{list.length ? `${plural(list.length, "kommende visning", "kommende visninger")}, hentet fra annonsene i dag tidlig.` : "Ingen av boligene har annonsert en visning fremover."}</p>
      <Choice label="Vis for" options={[["lagret", "Lagrede boliger"], ["start", "Alle i startfilteret"]]} value={which} onChange={setWhich} />
      {which === "lagret" && list.length > 0 && <div className="knapper"><button type="button" className="knapp" onClick={() => download(list)}>Last ned alle til kalenderen</button></div>}
      {weeks.map(w => (
        <section className="seksjon uke" key={w.week}>
          <header className="seksjon-topp"><h2>{date(w.week)} til {date(addDays(w.week, 6))}</h2></header>
          {w.days.map(d => (
            <div className="dag" key={d.day}><h3>{dayName(d.day)}</h3>
              <ol>{d.items.map(v => (
                <li key={v.h.id + v.iso}>
                  <time dateTime={v.iso}>{v.time}</time>
                  <button type="button" className="rekke-bilde" tabIndex={-1} aria-hidden="true" onClick={() => open(v.h.id)}><HomeImg h={v.h} /></button>
                  <div><button type="button" className="dag-navn" onClick={() => open(v.h.id)}>{v.h.addr}</button><small>{facts(v.h)} · {kr(v.h.total)}</small>
                    {which === "lagret" && v.clash.length > 0 && <small className="kollisjon">Starter tett på visningen i {v.clash.map(x => x.addr.split(",")[0]).join(" og ")}</small>}</div>
                  <button type="button" className="lenke liten" onClick={() => download([v])}>Til kalender</button>
                </li>))}</ol>
            </div>))}
        </section>))}
      {which === "lagret" && without.length > 0 && <p className="fotnote">Uten annonsert visning: {without.map(h => h.addr.split(",")[0]).join(", ")}. Kontakt megler for privatvisning.</p>}
      <p className="fotnote">Finn oppgir bare når visningen starter, så kalenderen får 45 minutter per visning. Vi varsler når det er under {MIN_GAP} minutter mellom to starttider. Tider kan endres på kort varsel, og noen visninger krever påmelding.</p>
    </div>
  );
}
