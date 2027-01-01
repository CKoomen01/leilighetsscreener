// Verktøyene assistenten kan bruke: søke, åpne, sammenligne, filtrere siden, hente markedstall og søke på nettet.
import { GRP, KOMMUNER, LEVEL, MODES, applyFilters, finnUrl, inMode, lastCut, median, perSqm, saleOf } from "./logic.js";
import { NO_FILTER } from "./store.js";
import { today } from "./format.js";
import { generate } from "./gemini.js";

const S = (type, description, extra = {}) => ({ type, description, ...extra });
const list = (description, values) => S("array", description, { items: { type: "string", ...(values ? { enum: values } : {}) } });
const FILTER = {
  kommuner: list("Tom = alle", Object.keys(KOMMUNER)),
  bydeler: list("Navn eller del av navn, f.eks. «Hinna»"),
  typer: list("leil = leilighet, smahus = rekkehus/tomannsbolig, ene = enebolig", Object.keys(GRP)),
  soverom: S("array", "Antall soverom. 3 betyr 3 eller flere.", { items: { type: "number" } }),
  min_kvm: S("number", "Minste areal"),
  maks_pris: S("number", "Maks totalpris i kr"),
  prisnivaa: S("string", "Mot sammenlignbare boliger", { enum: Object.keys(LEVEL) }),
  egner_seg_som: S("string", "oppussing, utleie (har utleiedel) eller klar (innflyttingsklar)", { enum: Object.keys(MODES) }),
  kun_nye: S("boolean", "Lagt ut siste sju dager"),
  kun_prisnedsatt: S("boolean", "Satt ned i pris"),
  fritekst: S("string", "Adresse eller bydel"),
  sorter: S("string", "billigst = mest under sammenlignbare", { enum: ["billigst", "pris", "kvm", "nyest", "kutt", "lengst"] }),
};
const obj = (properties, required) => ({ type: "object", properties, ...(required ? { required } : {}) });
const KODE = { finnkode: S("string", "Finn-koden") };

export const DECLARATIONS = [
  { name: "sok_boliger", description: "Søker i boligene til salgs uten å endre siden.", parameters: obj({ ...FILTER, antall: S("number", "Standard 8, maks 25") }) },
  { name: "vis_pa_siden", description: "Setter filtrene på siden. Bruk når brukeren ber deg vise, finne eller filtrere.", parameters: obj(FILTER) },
  { name: "sok_solgte", description: "Søker i solgte boliger: salgsdato, dager til salg, siste prisantydning, og salgspris når den er kjent.", parameters: obj({ kommuner: FILTER.kommuner, bydeler: FILTER.bydeler, typer: FILTER.typer, soverom: FILTER.soverom, min_kvm: FILTER.min_kvm, fritekst: FILTER.fritekst, antall: S("number", "Standard 10, maks 25") }) },
  { name: "hent_bolig", description: "Alle fakta, prishistorikk og sammenlignbare boliger for én bolig.", parameters: obj(KODE, ["finnkode"]) },
  { name: "apne_bolig", description: "Åpner boligen på siden.", parameters: obj(KODE, ["finnkode"]) },
  { name: "lagre_bolig", description: "Lagrer en bolig, eller fjerner den fra lagret.", parameters: obj({ ...KODE, lagre: S("boolean", "false = fjern") }, ["finnkode"]) },
  { name: "markedstall", description: "Medianpris per m² og antall per bydel, pluss SSBs prisindeks, årlige salgspriser og boliglånsrente.", parameters: obj({ kommune: S("string", "Kommune", { enum: Object.keys(KOMMUNER) }) }) },
  { name: "nettsok", description: "Søker på nettet: nabolag, regulering, skoler, nyheter, rente.", parameters: obj({ sporsmal: S("string", "Spørsmålet") }, ["sporsmal"]) },
];
export const STEP_LABEL = { sok_boliger: "Søker i boligene", vis_pa_siden: "Setter filtrene", sok_solgte: "Søker i solgte boliger", hent_bolig: "Henter boligen", apne_bolig: "Åpner boligen", lagre_bolig: "Oppdaterer lagret", markedstall: "Henter markedstall", nettsok: "Søker på nettet" };

function toFilter(a, homes) {
  const f = { ...NO_FILTER };
  if (a.kommuner) f.kom = a.kommuner;
  if (a.bydeler?.length) {
    const q = a.bydeler.map(s => String(s).toLowerCase());
    f.sub = [...new Set(homes.filter(h => q.some(s => h.sub.toLowerCase().includes(s))).map(h => `${h.kom}|${h.sub}`))];
    if (!f.sub.length) f.q = a.bydeler[0]; // kan være et strøk, ikke en bydel
  }
  if (a.typer) f.grp = a.typer;
  if (a.soverom) f.bed = [...new Set(a.soverom.map(n => Math.min(3, n)))];
  if (a.min_kvm) f.minSqm = a.min_kvm;
  if (a.maks_pris) f.maxPrice = a.maks_pris;
  if (a.prisnivaa) f.level = a.prisnivaa;
  if (a.egner_seg_som) f.mode = a.egner_seg_som;
  if (a.kun_nye) f.onlyNew = true;
  if (a.kun_prisnedsatt) f.onlyCut = true;
  if (a.fritekst) f.q = a.fritekst;
  if (a.sorter) f.sort = a.sorter;
  return f;
}

function brief(h, sales) {
  const s = h.status ? saleOf(h, sales) : null, c = lastCut(h);
  return {
    finnkode: h.id, adresse: h.addr, kommune: KOMMUNER[h.kom], bydel: h.sub, type: h.type, kvm: h.sqm, soverom: h.bed, byggeaar: h.year,
    totalpris: h.total, kr_per_kvm: Math.round(perSqm(h)), lenke: finnUrl(h), lagt_ut: h.pub,
    ...(h.status ? { status: h.status, solgt_dato: h.soldDate, dager_til_salg: h.days, siste_prisantydning: h.lastPrice, salgspris: s?.price ?? "ukjent" }
      : { prisnivaa: h.level?.lvl || "for få å sammenligne med", avvik_prosent: h.level?.diff != null ? Math.round(h.level.diff * 100) : null, sammenlignbare: h.level?.n || 0 }),
    ...(c ? { satt_ned_prosent: Math.round(c.drop * 1000) / 10 } : {}),
  };
}

export const createExecutor = getCtx => async (name, a) => {
  const c = getCtx();
  const byId = id => c.byId.get(String(id).replace(/\D/g, ""));
  switch (name) {
    case "sok_boliger": {
      const r = applyFilters(c.homes, toFilter(a, c.homes), today());
      return { treff: r.length, boliger: r.slice(0, Math.min(25, a.antall || 8)).map(h => brief(h, c.sales)) };
    }
    case "vis_pa_siden": {
      const f = toFilter(a, c.homes), r = applyFilters(c.homes, f, today());
      c.setFilters(f);
      c.go("boliger");
      return { viser: r.length, forste: r.slice(0, 3).map(h => brief(h, c.sales)) };
    }
    case "sok_solgte": {
      const pool = (c.sold || []).filter(h => h.status === "solgt");
      const r = applyFilters(pool, toFilter(a, pool), today()).sort((x, y) => (x.soldDate < y.soldDate ? 1 : -1));
      return { treff: r.length, median_dager_til_salg: median(r.map(h => h.days).filter(d => d >= 0)), boliger: r.slice(0, Math.min(25, a.antall || 10)).map(h => brief(h, c.sales)) };
    }
    case "hent_bolig": {
      const h = byId(a.finnkode);
      if (!h) return { feil: "Boligen finnes ikke i datasettet." };
      return { ...brief(h, c.sales), prisantydning: h.price, fellesgjeld: h.debt, felleskostnader: h.shared, eierform: h.own, etasje: h.floor, energimerke: h.energy, fasiliteter: h.fac, prishistorikk: h.prices, standardord: [...(h.strong || []), ...(h.light || []), ...(h.modern || [])], egner_seg_som: Object.keys(MODES).filter(m => inMode(h, m)).map(m => MODES[m]), notat: c.notes[h.id], median_sammenlignbare: h.level?.med, lignende: (h.level?.ids || []).map(byId).filter(Boolean).slice(0, 12).map(x => brief(x, c.sales)) };
    }
    case "apne_bolig": {
      const h = byId(a.finnkode);
      if (!h) return { feil: "Boligen finnes ikke i datasettet." };
      c.open(h.id);
      return { ok: true };
    }
    case "lagre_bolig": {
      const h = byId(a.finnkode);
      if (!h) return { feil: "Boligen finnes ikke i datasettet." };
      if (c.saved.includes(h.id) !== (a.lagre !== false)) c.toggleSaved(h.id);
      return { ok: true };
    }
    case "markedstall": {
      const pool = c.homes.filter(h => !h.new && (!a.kommune || h.kom === a.kommune)), m = {};
      for (const h of pool) ((m[`${KOMMUNER[h.kom]}: ${h.sub}`] ||= {})[h.grp] ||= []).push(perSqm(h));
      const k = c.market || {}, nr = { stavanger: "1103", sandnes: "1108", sola: "1124", randaberg: "1127" };
      return {
        bydeler_prisantydning_kr_per_kvm: Object.fromEntries(Object.entries(m).map(([s, g]) => [s, Object.fromEntries(Object.entries(g).map(([t, v]) => [GRP[t], { antall: v.length, median: v.length >= 5 ? Math.round(median(v)) : "for få" }]))])),
        ssb_salgspris_kr_per_kvm: Object.fromEntries(Object.entries(nr).filter(([id]) => !a.kommune || id === a.kommune).map(([id, n]) => [KOMMUNER[id], Object.fromEntries([["01", "enebolig"], ["02", "småhus"], ["03", "blokkleilighet"]].map(([t, navn]) => [navn, (k.sqmSSB?.[n]?.[t] || []).slice(-5)]))])),
        prisindeks_stavanger: k.priceIndex?.["002"]?.slice(-9), boliglansrente: k.mortgage?.at(-1),
      };
    }
    case "nettsok": {
      const r = await generate({ system: "Du hjelper en norsk boligkjøper i Stavanger-området. Svar kort på bokmål med tall, datoer og forbehold.", messages: [{ role: "user", text: a.sporsmal }], search: true });
      return { svar: r.text, kilder: r.sources.slice(0, 5) };
    }
    default: return { feil: `Ukjent verktøy ${name}` };
  }
};

export const systemPrompt = c => `Du er assistenten på Boligscreener Nord-Jæren, en side med boliger til salgs i Stavanger, Sandnes, Sola og Randaberg. Brukeren skal kjøpe, ikke leie. Startfilteret på siden er minst 50 m² og 1–2 soverom.

Svar på norsk bokmål, kort og konkret. Bruk verktøyene i stedet for å gjette. Når brukeren ber deg finne eller vise boliger, bruk vis_pa_siden og nevn de beste treffene. Lenk boliger slik: [adresse](lenke).

Prisnivået sammenligner kr/m² med boliger av samme type i samme bydel (innenfor 3 km i Sandnes, Sola og Randaberg), areal innenfor 20 % og byggeår innenfor 15 år. Billig er minst 8 % under medianen, dyr minst 8 % over. Alt bygger på prisantydninger. Si aldri at en prisantydning er en salgspris; er salgsprisen ukjent, si det. Loggen startet ${(c.meta?.kommuner || []).map(k => `${k.since} for ${k.name}`).join(", ")}. Minn om tilstandsrapport og salgsoppgave når brukeren vurderer en konkret bolig.

Sist oppdatert ${c.meta?.updated}. ${c.homes.length} boliger til salgs. I dag er det ${today()}.`;
