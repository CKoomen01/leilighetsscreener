// Logikk for visninger, sammenligning, forhandling, gater, sesong, budsjett og ukens utgave. Ren og testbar.
import { addDays, daysBetween } from "./format.js";
import { KOMMUNER, lastCut, median, perSqm } from "./logic.js";

// ── Visninger ────────────────────────────────────────────────────────────
const OSLO = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
export const oslo = iso => { const [d, t] = OSLO.format(new Date(iso)).split(" "); return { day: d, time: t }; };
export const weekStart = day => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
export const MIN_GAP = 45; // minutter mellom to starttider før vi varsler

/** Kommende visninger gruppert på uke og dag. `clash` peker på visninger som starter for tett. */
export function viewingPlan(homes, now = Date.now()) {
  const list = homes.flatMap(h => (h.viewings || (h.viewing ? [h.viewing] : [])).map(iso => ({ h, iso, t: Date.parse(iso), ...oslo(iso) })))
    .filter(v => v.t >= now).sort((a, b) => a.t - b.t || a.h.id.localeCompare(b.h.id));
  for (const v of list) v.clash = list.filter(w => w.h.id !== v.h.id && Math.abs(w.t - v.t) < MIN_GAP * 6e4).map(w => w.h);
  const weeks = [];
  for (const v of list) {
    const w = weekStart(v.day);
    if (weeks.at(-1)?.week !== w) weeks.push({ week: w, days: [] });
    const days = weeks.at(-1).days;
    if (days.at(-1)?.day !== v.day) days.push({ day: v.day, items: [] });
    days.at(-1).items.push(v);
  }
  return { list, weeks };
}

const icsText = s => String(s).replace(/[\\;,]/g, c => `\\${c}`).replace(/\r?\n/g, "\\n");
const icsTime = t => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, "");
const fold = l => { // maks 75 byte per linje
  const out = []; let cur = "", n = 0;
  for (const c of l) { const b = new TextEncoder().encode(c).length; if (n + b > 73) { out.push(cur); cur = ""; n = 0; } cur += c; n += b; }
  return [...out, cur].join("\r\n ");
};
/** Kalenderfil. Finn oppgir ikke sluttid, så hver visning settes til 45 minutter. */
export function toIcs(items, url, now = Date.now()) {
  const ev = items.flatMap(({ h, t }) => ["BEGIN:VEVENT", `UID:${h.id}-${t}@boligscreener`, `DTSTAMP:${icsTime(now)}`, `DTSTART:${icsTime(t)}`, `DTEND:${icsTime(t + 45 * 6e4)}`,
    `SUMMARY:${icsText(`Visning: ${h.addr}`)}`, `LOCATION:${icsText(h.addr)}`, `DESCRIPTION:${icsText(`${h.type}, ${h.sqm} m²\n${url(h)}\nSluttid er ikke oppgitt. Sjekk tid og påmelding i annonsen.`)}`, "END:VEVENT"]);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Boligscreener//NO", "CALSCALE:GREGORIAN", ...ev, "END:VCALENDAR", ""].map(fold).join("\r\n");
}

// ── Sammenligning ────────────────────────────────────────────────────────
/** Beste verdi i en rad. Markeres bare når minst to har verdi og de ikke er like. */
export function best(values, dir) {
  const v = values.filter(x => typeof x === "number" && Number.isFinite(x));
  if (!dir || v.length < 2 || Math.min(...v) === Math.max(...v)) return null;
  return dir < 0 ? Math.min(...v) : Math.max(...v);
}

// ── Dager på markedet og forhandling ─────────────────────────────────────
/** Dager ute, regnet fra første annonse når boligen er lagt ut på nytt. */
export const daysOut = (h, today) => { const p = h.relist?.pub || h.pub || h.first; return p ? Math.max(0, daysBetween(p, today)) : null; };

/** Hvor fort lignende boliger ble solgt. Bydelen brukes når minst 5 er solgt der, ellers kommunen. Aldri på tvers av kommuner. */
export function salePace(h, sold) {
  const s = (sold || []).filter(x => x.status === "solgt" && !x.new && x.days >= 0 && x.kom === h.kom && x.grp === h.grp && x.id !== h.id);
  const near = s.filter(x => x.sub === h.sub);
  const use = near.length >= 5 ? near : s;
  return use.length >= 5 ? { days: median(use.map(x => x.days)), n: use.length, where: use === near && h.sub !== KOMMUNER[h.kom] ? h.sub : KOMMUNER[h.kom] } : null;
}

export function bargaining(h, sold, today) {
  if (h.new || h.status) return null;
  const days = daysOut(h, today), pace = salePace(h, sold), cut = lastCut(h), why = [];
  let score = 0;
  const add = (p, text) => { score += p; why.push({ p, text }); };
  if (days != null && pace) {
    const since = h.relist ? ", regnet fra første annonse" : "";
    const txt = `Ute i ${days} dager${since}. Halvparten av de ${pace.n} siste solgte i ${pace.where} var solgt innen ${Math.round(pace.days)} dager.`;
    add(days > Math.max(60, pace.days * 2.5) ? 2 : days > Math.max(30, pace.days * 1.5) ? 1 : days <= 10 ? -1 : 0, txt);
  } else if (days != null) add(days > 90 ? 2 : days > 45 ? 1 : days <= 10 ? -1 : 0, `Ute i ${days} dager. For få solgte til å si hva som er vanlig her.`);
  if (cut) add(1, `Satt ned ${Math.round(Math.abs(cut.drop) * 1000) / 10} %`.replace(".", ",") + ".");
  if (h.relist) add(1, "Lagt ut på nytt etter at forrige annonse ble avsluttet.");
  if (h.level?.lvl === "dyr") add(1, `Priset ${Math.round(h.level.diff * 100)} % over lignende boliger.`);
  if (h.level?.lvl === "billig") add(-1, `Allerede ${Math.round(-h.level.diff * 100)} % under lignende boliger, så flere kan være interessert.`);
  return { room: score >= 3 ? "godt" : score >= 1 ? "noe" : "lite", score, why, days, pace };
}

// ── Gatehistorikk ────────────────────────────────────────────────────────
/** «Breivikveien 33 D, Stavanger» → { street, no }. null når adressen mangler husnummer. */
export function street(h) {
  const m = /^(.*?\D)\s*(\d+)\s*([a-zæøå]?)\b/i.exec((h.addr || "").split(",")[0].trim());
  const name = m?.[1].trim().toLowerCase().replace(/\s+/g, " ");
  return name && name.length > 2 ? { street: name, no: +m[2] } : null;
}
export function streetLog(h, all) {
  const s = street(h);
  if (!s) return null;
  const rows = all.filter(x => x.id !== h.id && x.kom === h.kom).map(x => ({ h: x, s: street(x) })).filter(x => x.s?.street === s.street)
    .map(x => ({ h: x.h, building: x.s.no === s.no }));
  return rows.sort((a, b) => b.building - a.building || ((b.h.soldDate || b.h.pub || "") > (a.h.soldDate || a.h.pub || "") ? 1 : -1));
}

// ── Beste tid å kjøpe ────────────────────────────────────────────────────
/** Typisk prisendring fra kvartalet før, av SSBs ujusterte indeks. */
export function seasons(index) {
  const q = { K1: [], K2: [], K3: [], K4: [] };
  for (let i = 1; i < (index || []).length; i++) q[index[i][0].slice(-2)]?.push(index[i][1] / index[i - 1][1] - 1);
  return Object.entries(q).filter(([, v]) => v.length >= 8).map(([k, v]) => ({ k, med: median(v), up: v.filter(x => x > 0).length, n: v.length }));
}
/** Måned for måned fra egen logg: snitt til salgs og andel satt ned. Måneder med under 15 dager data utelates. */
export function monthlyLog(trends, koms, grp) {
  const out = new Map();
  (trends?.dates || []).forEach((d, i) => {
    const s = koms.map(k => trends.series[`${k}|*|${grp || "*"}`]).filter(Boolean);
    const n = s.map(x => x.n[i]).filter(v => v != null);
    if (!n.length) return;
    const m = d.slice(0, 7);
    if (!out.has(m)) out.set(m, { month: m, days: 0, n: 0, cuts: 0 });
    const o = out.get(m);
    o.days++; o.n += n.reduce((a, b) => a + b, 0); o.cuts += s.reduce((a, x) => a + (x.cuts[i] || 0), 0);
  });
  return [...out.values()].filter(o => o.days >= 15).map(o => ({ ...o, n: o.n / o.days, cutRate: (o.cuts / o.days) * 30 / (o.n / o.days) }));
}

// ── Hva får vi for pengene ───────────────────────────────────────────────
/** Brukte boliger til 85–100 % av beløpet, per bydel. Minst 3 må ligge bak tallet. */
export function forBudget(homes, sold, budget, grp, today) {
  const m = new Map();
  const pool = [...homes, ...(sold || []).filter(h => h.status === "solgt" && daysBetween(h.soldDate, today) <= 90)];
  for (const h of pool) {
    if (h.new || (grp && h.grp !== grp) || !(h.total <= budget && h.total >= budget * 0.85)) continue;
    const k = `${h.kom}|${h.sub}`;
    if (!m.has(k)) m.set(k, { key: k, kom: h.kom, sub: h.sub, list: [] });
    m.get(k).list.push(h);
  }
  return [...m.values()].map(r => ({ ...r, n: r.list.length, now: r.list.filter(h => !h.status).length, sqm: median(r.list.map(h => h.sqm)), bed: median(r.list.map(h => h.bed)), year: median(r.list.map(h => h.year)) }))
    .filter(r => r.n >= 3).sort((a, b) => b.sqm - a.sqm);
}

// ── Ukens utgave ─────────────────────────────────────────────────────────
/** Utgaven kommer søndag og dekker de sju hele dagene før (søndag til lørdag). */
export const latestIssue = today => addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
export function issue(day, homes, sold, trends) {
  const from = addDays(day, -7), to = addDays(day, -1), inWeek = d => d && d >= from && d <= to;
  const all = [...homes, ...(sold || [])];
  const ended = (sold || []).filter(h => h.status === "solgt" && inWeek(h.soldDate));
  const cuts = all.flatMap(h => (h.prices || []).slice(1).map((p, i) => ({ h, date: p[0], to: p[1], drop: p[1] / h.prices[i][1] - 1 }))).filter(c => c.drop < 0 && inWeek(c.date)).sort((a, b) => a.drop - b.drop);
  const fresh = all.filter(h => inWeek(h.pub));
  const finds = homes.filter(h => inWeek(h.pub) && !h.new && h.level?.lvl === "billig" && h.level.diff > -0.35).sort((a, b) => a.level.diff - b.level.diff);
  const dates = trends?.dates || [], koms = Object.keys(KOMMUNER);
  const hasData = d => { const i = dates.indexOf(d); return i >= 0 && koms.some(k => trends.series[`${k}|*|*`]?.n[i] != null); };
  const covered = Array.from({ length: 7 }, (_, i) => addDays(from, i)).filter(hasData).length;
  // Salgstallet er ukjent så lenge avsluttede annonser fra uken ikke er sjekket
  const soldKnown = Array.from({ length: 7 }, (_, i) => dates.indexOf(addDays(from, i))).every(i => i < 0 || koms.every(k => { const s = trends.series[`${k}|*|*`]; return s?.n[i] == null || s.sold[i] != null; }));
  const days = ended.map(h => h.days).filter(d => d >= 0);
  return { day, from, to, covered, soldKnown, fresh, cuts, sold: ended, finds, fastest: [...ended].filter(h => h.days >= 0).sort((a, b) => a.days - b.days), days: days.length >= 5 ? median(days) : null, biggest: [...ended].sort((a, b) => (perSqm(b) || 0) - (perSqm(a) || 0))[0] || null };
}

// ── Felles liste ─────────────────────────────────────────────────────────
export const VOTES = { ja: "Ja", kanskje: "Kanskje", nei: "Nei" };
/** Grupperer alle boliger minst én har stemt på eller lagret. */
export function agree(mine, theirs, saved, theirSaved) {
  const g = { enige: [], uenige: [], venter: [], nei: [] };
  for (const id of new Set([...saved, ...theirSaved, ...Object.keys(mine), ...Object.keys(theirs)])) {
    const a = mine[id], b = theirs[id];
    if (!a || !b) g[(a || b) === "nei" ? "nei" : "venter"].push(id);
    else if (a === "nei" && b === "nei") g.nei.push(id);
    else if (a === b || (a !== "nei" && b !== "nei")) g.enige.push(id);
    else g.uenige.push(id);
  }
  g.enige.sort((x, y) => (mine[y] === "ja") + (theirs[y] === "ja") - (mine[x] === "ja") - (theirs[x] === "ja"));
  return g;
}
