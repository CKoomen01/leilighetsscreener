// Ren logikk uten React, slik at den kan testes med node --test.
import { daysBetween } from "./format.js";

export const KOMMUNER = { stavanger: "Stavanger", sandnes: "Sandnes", sola: "Sola", randaberg: "Randaberg" };
export const GRP = { leil: "Leilighet", smahus: "Rekkehus og tomannsbolig", ene: "Enebolig" };
export const LEVEL = { billig: "Billig", normal: "Normal", dyr: "Dyr" };
export const MODES = { oppussing: "Oppussingsobjekt", utleie: "Har utleiedel", klar: "Klar for innflytting" };
export const finnUrl = h => h.url || `https://www.finn.no/realestate/homes/ad.html?finnkode=${h.id}`;
export const perSqm = h => (h.sqm && h.total ? h.total / h.sqm : null);

export function inMode(h, mode) {
  if (mode === "oppussing") return !!h.reno && h.reno !== "ingen";
  if (mode === "utleie") return !!h.rental;
  if (mode === "klar") return (!h.reno || h.reno === "ingen") && (h.new || (h.modern || []).length > 0);
  return true;
}

// Siste prisnedsettelse: { from, to, drop, date } eller null
export function lastCut(h) {
  const p = h.prices || [];
  for (let i = p.length - 1; i > 0; i--) if (p[i][1] < p[i - 1][1]) return { from: p[i - 1][1], to: p[i][1], drop: p[i][1] / p[i - 1][1] - 1, date: p[i][0] };
  return null;
}

export function applyFilters(homes, f, today) {
  const q = (f.q || "").trim().toLowerCase();
  const out = homes.filter(h =>
    (!f.kom.length || f.kom.includes(h.kom)) &&
    (!f.sub.length || f.sub.includes(`${h.kom}|${h.sub}`)) &&
    (!f.grp.length || f.grp.includes(h.grp)) &&
    (!f.bed.length || f.bed.some(b => (b === 3 ? h.bed >= 3 : h.bed === b))) &&
    (!f.minSqm || h.sqm >= f.minSqm) &&
    (!f.maxPrice || h.total <= f.maxPrice) &&
    (!f.level || h.level?.lvl === f.level) &&
    (!f.mode || inMode(h, f.mode)) &&
    (!f.onlyNew || (h.pub && daysBetween(h.pub, today) <= 7)) &&
    (!f.onlyCut || lastCut(h)) &&
    (!q || `${h.addr} ${h.sub} ${h.local || ""}`.toLowerCase().includes(q)));
  const last = v => (v == null || Number.isNaN(v) ? Infinity : v);
  const key = {
    billigst: h => last(h.level?.lvl ? h.level.diff : null),
    pris: h => last(h.total),
    kvm: h => last(perSqm(h)),
    nyest: h => -Date.parse(h.pub || h.first || 0),
    kutt: h => last(lastCut(h)?.drop),
    lengst: h => last(Date.parse(h.pub || h.first || "")),
  }[f.sort] || (h => last(h.total));
  return out.sort((a, b) => { const x = key(a), y = key(b); return x === y ? 0 : x < y ? -1 : 1; });
}

export const median = a => {
  const s = a.filter(v => v != null && !Number.isNaN(v)).sort((x, y) => x - y);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};

// Salgspris: din egen først, ellers en kontrollert fra datafilen
export function saleOf(h, sales) {
  const own = sales[h.id];
  const s = own ? { price: own.price, source: "Lagt inn av deg" } : h.sale;
  if (!s?.price) return null;
  const ask = h.lastPrice ?? h.price;
  return { ...s, over: ask ? s.price / ask - 1 : null };
}

// Leser «4 150 000», «4,15 mill» og «4.15». Gir { price } eller { error }, og { warn } når prisen er usannsynlig.
export function parseSale(text, ask) {
  let t = String(text || "").toLowerCase().replace(/kr|mill(ioner|\.)?|\s|\u00a0/g, "").replace(/,-$/, "");
  if (/^\d{1,3}([.]\d{3}){2}$/.test(t)) t = t.replace(/\./g, "");
  let v = Number(t.replace(",", "."));
  if (!t || !Number.isFinite(v) || v <= 0) return { error: "Skriv prisen som 4150000 eller 4,15 mill." };
  if (v < 1000) v *= 1e6;
  v = Math.round(v);
  if (v < 200000) return { error: "Prisen er for lav til å være en salgspris." };
  const r = ask ? v / ask : 1;
  return r < 0.75 || r > 1.35 ? { price: v, warn: `Det er ${Math.round(Math.abs(r - 1) * 100)} % ${r < 1 ? "under" : "over"} prisantydningen.` } : { price: v };
}

// Ukesummer (mandag som start). Uker uten en eneste dag med data blir null.
export function weekly(dates, values) {
  const weeks = [];
  dates.forEach((d, i) => {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    const w = t.toISOString().slice(0, 10);
    if (weeks.at(-1)?.week !== w) weeks.push({ week: w, value: null, days: 0 });
    const cur = weeks.at(-1);
    if (values[i] != null) { cur.value = (cur.value || 0) + values[i]; cur.days++; }
  });
  return weeks;
}
