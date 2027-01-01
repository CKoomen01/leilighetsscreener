import { useMemo, useState } from "react";
import { useApp } from "../lib/data.js";
import { issue, latestIssue } from "../lib/more.js";
import { addDays, date, dateY, kr, mill, num, pct, pctAbs, plural, today } from "../lib/format.js";
import { HomeImg, HomeRow, Photo, bilder, facts } from "./ui.jsx";
import { photoFor } from "./Front.jsx";

const START = "2026-10-18"; // første hele uke i loggen

export default function Weekly() {
  const { homes, sold, trends, meta, open } = useApp();
  const last = latestIssue(today());
  const [day, setDay] = useState(last);
  const u = useMemo(() => issue(day, homes, sold, trends), [day, homes, sold, trends]);
  const no = Math.round((Date.parse(day) - Date.parse(START)) / (7 * 864e5)) + 1;
  const covers = Object.keys(bilder).filter(k => k.startsWith("forside"));
  const find = u.finds[0], cut = u.cuts[0], quick = u.fastest[0];
  const lead = find || cut?.h || quick;
  const text = [
    u.fresh.length && `${plural(u.fresh.length, "bolig", "boliger")} ble lagt ut i løpet av uken${u.finds.length ? `, og ${u.finds.length === 1 ? "én" : num(u.finds.length)} av dem ligger klart under lignende boliger` : ""}.`,
    u.cuts.length === 1 ? `Bare én selger satte ned prisen: ${cut.h.addr.split(",")[0]} med ${pctAbs(cut.drop, 1)}.` : u.cuts.length ? `${num(u.cuts.length)} selgere satte ned prisen, mest i ${cut.h.addr.split(",")[0]} med ${pctAbs(cut.drop, 1)}.` : "Ingen satte ned prisen.",
    u.sold.length ? `${plural(u.sold.length, "bolig", "boliger")} ble meldt solgt${u.days != null ? `, og halvparten gikk på ${num(Math.round(u.days))} dager eller mindre` : ""}.` : u.soldKnown ? "Ingen boliger ble meldt solgt." : "Salgene fra denne uken er ikke sjekket ennå.",
    quick && `Raskest gikk ${quick.addr.split(",")[0]}, etter ${plural(quick.days, "dag", "dager")}.`,
  ].filter(Boolean);
  return (
    <>
      <section className="forside utgave">
        <Photo id={(lead && photoFor(lead)) || covers[no % covers.length]} className="forside-bilde" eager />
        <div className="forside-tekst"><p className="stikk">Utgave {no}, {dateY(day)}</p><h1>Ukens utgave</h1><p className="ingress">{date(u.from)} til {date(u.to)} på Nord-Jæren</p></div>
      </section>
      <div className="side">
        <nav className="bla" aria-label="Utgaver"><button type="button" className="lenke" disabled={day <= START} onClick={() => setDay(d => addDays(d, -7))}>← Forrige uke</button><button type="button" className="lenke" disabled={day >= last} onClick={() => setDay(d => addDays(d, 7))}>Neste uke →</button></nav>
        {!u.covered ? <p className="ingress">Det finnes ingen data fra denne uken, fordi innhentingen sto stille.</p> : <>
          <p className="ukestekst">{text.join(" ")}</p>
          {find && (
            <article className="ukesfunn"><button type="button" onClick={() => open(find.id)} aria-label={find.addr}><HomeImg h={find} /></button>
              <div><h2>Ukens funn</h2><h3><button type="button" onClick={() => open(find.id)}>{find.addr}</button></h3><p>{facts(find)}</p><p>Totalprisen er {kr(find.total)}. Det er {pctAbs(find.level.diff)} under medianen for {plural(find.level.n, "lignende bolig", "lignende boliger")}. Sjekk tilstandsrapporten før du tror på prisen.</p></div></article>)}
          <div className="seksjon to-spalter">
            <div><header className="seksjon-topp"><h2>Prisavslag</h2></header>{u.cuts.length ? <ol className="rekker">{u.cuts.slice(0, 6).map((c, i) => <HomeRow key={c.h.id + c.date} h={c.h} no={i + 1} right={<><b>{pct(c.drop, 1)}</b><small>{mill(c.to)}</small></>} />)}</ol> : <p className="tom">Ingen denne uken.</p>}</div>
            <div><header className="seksjon-topp"><h2>Solgt raskest</h2></header>{u.fastest.length ? <ol className="rekker">{u.fastest.slice(0, 6).map((h, i) => <HomeRow key={h.id} h={h} no={i + 1} right={<><b>{plural(h.days, "dag", "dager")}</b><small>{mill(h.lastPrice)} i prisantydning</small></>} />)}</ol> : <p className="tom">Ingen bekreftet solgt denne uken.</p>}</div>
          </div>
          <p className="fotnote">Ny utgave hver søndag. {u.covered < 7 && `Det finnes data fra ${u.covered} av 7 dager denne uken. `}{meta?.unchecked > 0 && `${num(meta.unchecked)} avsluttede annonser er ikke sjekket ennå, så tallene for solgte kan øke. `}Sandnes, Sola og Randaberg er med fra 1. januar 2027.</p>
        </>}
      </div>
    </>
  );
}
