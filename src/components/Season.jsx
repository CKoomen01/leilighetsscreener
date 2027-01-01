import { useApp } from "../lib/data.js";
import { KOMMUNER } from "../lib/logic.js";
import { monthlyLog, seasons } from "../lib/more.js";
import { num, pct } from "../lib/format.js";

const Q = { K1: "Januar til mars", K2: "April til juni", K3: "Juli til september", K4: "Oktober til desember" };
const mName = m => new Date(`${m}-15T00:00:00Z`).toLocaleDateString("nb-NO", { month: "long", year: "numeric" });

export default function Season({ koms, grp }) {
  const { market, trends } = useApp();
  const s = seasons(market?.priceIndex?.["002"]), log = monthlyLog(trends, koms, grp);
  if (!s.length) return null;
  const lo = s.reduce((a, b) => (b.med < a.med ? b : a)), hi = s.reduce((a, b) => (b.med > a.med ? b : a)), max = Math.max(...s.map(x => Math.abs(x.med)));
  return (
    <section className="seksjon"><header className="seksjon-topp"><h2>Beste tid å kjøpe</h2></header>
      <p className="ukestekst">I Stavanger har prisene vært svakest fra {Q[lo.k].toLowerCase()}, og steget mest fra {Q[hi.k].toLowerCase()}. {["K3", "K4"].includes(lo.k) && ["K1", "K2"].includes(hi.k) && "Historisk har det derfor vært gunstigere å kjøpe om høsten enn om våren."}</p>
      <div className="to-spalter">
        <div><h3 className="liten-tittel">Typisk prisendring fra kvartalet før</h3>
          <ul className="sesong">{s.map(x => <li key={x.k}><span>{Q[x.k]}</span><i><b className={x.med < 0 ? "ned" : ""} style={{ width: `${(Math.abs(x.med) / max) * 50}%` }} /></i><strong>{pct(x.med, 1)}</strong><small>steg {x.up} av {x.n} år</small></li>)}</ul>
          <p className="fotnote">Median av SSBs prisindeks for brukte boliger i Stavanger siden 2005, ikke sesongjustert (tabell 07221). Et mønster bakover er ingen garanti fremover.</p></div>
        <div><h3 className="liten-tittel">Vår egen logg, måned for måned</h3>
          {log.length ? <table className="tabell"><thead><tr><th>Måned</th><th className="h">Til salgs i snitt</th><th className="h">Satt ned per 100 boliger</th></tr></thead><tbody>{log.map(m => <tr key={m.month}><td>{mName(m.month)}</td><td className="h">{num(m.n)}</td><td className="h">{num(m.cutRate * 100)}</td></tr>)}</tbody></table> : <p className="tom">Ingen hele måneder for dette utvalget ennå.</p>}
          <p className="fotnote">{koms.map(k => KOMMUNER[k]).join(", ")}. Måneder med under 15 dager data er utelatt. Utvalg og prisavslag kan først sammenlignes over året når loggen har gått i tolv måneder, i oktober 2027.</p></div>
      </div>
    </section>);
}
