// Spørsmål til megler. Listen lages alltid av faste regler; Gemini kan lage en grundigere når brukeren ber om det.
import { daysBetween, kr } from "./format.js";
import { lastCut, perSqm } from "./logic.js";

export function baseQuestions(h, today) {
  const q = [], age = h.year ? +today.slice(0, 4) - h.year : null, leil = h.grp === "leil";
  const andel = /andel|aksje|borett/i.test(h.own || "");
  if (h.relist) q.push("Hvorfor ble ikke boligen solgt forrige gang den lå ute?");
  else if (h.pub && daysBetween(h.pub, today) > 45) q.push(`Boligen har ligget ute i ${daysBetween(h.pub, today)} dager. Hva har interessentene innvendt?`);
  if (lastCut(h)) q.push("Hvorfor ble prisen satt ned, og har det kommet bud?");
  if (h.debt > 0) q.push(`Hva er renten og nedbetalingstiden på fellesgjelden på ${kr(h.debt)}, og når slutter en eventuell avdragsfri periode?`);
  if (andel || leil) q.push(h.shared ? `Hva dekker felleskostnadene på ${kr(h.shared)}, og er det vedtatt økninger?` : "Hva er felleskostnadene, og er det vedtatt økninger?");
  if (leil) q.push("Er det planlagt eller vedtatt større vedlikehold i bygget?");
  if (!h.year) q.push("Når ble boligen bygget?");
  if (!h.new && age > 20 && !h.renYear) q.push("Når ble bad, kjøkken, rør og elektrisk anlegg sist oppgradert, og finnes det dokumentasjon?");
  if (h.renYear) q.push(`Hva ble gjort i ${h.renYear}, og er arbeidet utført av fagfolk med dokumentasjon?`);
  if (!h.new) q.push("Hvilke forhold har fått tilstandsgrad 2 eller 3 i tilstandsrapporten, og hva koster det å utbedre?");
  if (!h.energy) q.push("Hva er energimerket og årlig strømforbruk?");
  if (leil && h.floor > 2 && !(h.fac || []).some(f => /heis/i.test(f))) q.push("Er det heis i bygget?");
  if (!(h.fac || []).some(f => /garasje|p-plass|parkering/i.test(f))) q.push("Hvilke parkeringsmuligheter finnes, og hva koster de?");
  if (h.rental) q.push("Er utleiedelen godkjent som egen boenhet?");
  if (!leil && age > 30) q.push("Når ble tak og drenering sist skiftet?");
  if (h.new) q.push("Når er overtakelsen, og hva skjer hvis den blir forsinket?");
  return q;
}

export function questionPrompt(h, base, room) {
  const fakta = { adresse: h.addr, bydel: h.sub, type: h.type, eierform: h.own, kvm: h.sqm, soverom: h.bed, etasje: h.floor, byggeaar: h.year, oppgradert: h.renYear, energimerke: h.energy, prisantydning: h.price, totalpris: h.total, kr_per_kvm: Math.round(perSqm(h) || 0), fellesgjeld: h.debt, felleskostnader: h.shared, nybygg: h.new, utleiedel: h.rental, fasiliteter: h.fac, ord_i_annonsen: [...(h.strong || []), ...(h.light || []), ...(h.modern || [])], prishistorikk: h.prices, prisnivaa: h.level?.lvl, avvik_prosent: h.level?.diff != null ? Math.round(h.level.diff * 100) : null, lagt_ut: h.pub, lagt_ut_paa_nytt: h.relist || null, forhandling: room?.why.map(w => w.text) };
  return {
    system: "Du hjelper en norsk boligkjøper med å forberede visning. Lag 8 til 12 konkrete spørsmål til megler for akkurat denne boligen. Bruk bare opplysningene du får, og finn aldri på feil eller fakta. Er noe ukjent, still spørsmål om det. Ta hensyn til boligtype, eierform og alder. Spør ikke om noe som allerede er besvart. Del i «Viktigst», «Økonomi» og «Tilstand» med fet skrift og punktlister. Høyst én kort setning om hvorfor etter hvert spørsmål. Bokmål, ingen innledning eller avslutning.",
    messages: [{ role: "user", text: `Fakta: ${JSON.stringify(fakta)}\n\nDisse standardspørsmålene er et utgangspunkt: ${base.join(" ")}` }],
  };
}
