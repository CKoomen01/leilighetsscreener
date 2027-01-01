# Boligscreener Nord-Jæren – spesifikasjon

Side for å finne bolig til kjøps i Stavanger, Sandnes, Sola og Randaberg. Bokmål overalt. Ingen leie, kalkulator, reisetid eller daglig AI-tekst.

## Faste regler
- **Finn:** bare søkesider og annonsesider (`/realestate/homes/search.html`, `/realestate/homes/ad.html`), én gang om dagen, minst 1,2 s pause. Aldri `&sort=`, `/map` eller Solgtkart (sperret i robots.txt). Stopp ved 403/429; aldri omgå en sperre.
- **Hjemla og EiendomsMegler 1:** aldri automatisk (vilkårene forbyr det). Bare lenker.
- Annonsetekst og annonsetittel publiseres ikke. Bare fakta og treff på standardord.
- Prisene er prisantydninger. Salgspris vises bare når den faktisk er kjent.
- Loggene i Actions er offentlige: skriv antall, aldri e-postadresse eller lagrede boliger.
- Hull i innhentingen vises som hull. Ingenting interpoleres.
- Loggen slettes aldri.

## Filer i `public/data/` (lages av Python, leses av siden)
Datoer er `YYYY-MM-DD` i norsk tid. Ukjent felt utelates eller er `null`.

`meta.json`: `{updated (ISO), lastOk (dato), stale (bool), count, sold, gaps: [["2026-11-02","2026-11-16"], ...], kommuner: [{id, name, since}]}`

`homes.json` (til salgs nå), liste av:
`{id, kom, sub, addr, type, grp, own, price, total, debt, debtEst, shared, sqm, plot, bed, rooms, floor, year, renYear, energy, fac[], lat, lon, img, broker, pub, first, prices: [[dato, pris]], viewing, reno, strong[], light[], modern[], rental, new, url, level}`
- `kom`: `stavanger|sandnes|sola|randaberg`. `sub`: Finns bydel, ellers kommunenavnet. `grp`: `leil|smahus|ene`. `reno`: `ingen|lett|middels|total`.
- `total` = prisantydning + fellesgjeld + omkostninger. kr/m² regnes av `total / sqm`.
- `pub` = første publisering (første PLAY i annonsens historikk når den finnes).
- `viewings`: alle kommende visninger (ISO, UTC). Finn oppgir bare starttid.
- `relist`: `{id, pub, seen, price}` for forrige annonse når boligen er lagt ut på nytt. Regelen er streng, se `relisted()`.
- `level`: `{lvl: "billig"|"normal"|"dyr"|null, med, diff, n, ids[]}`. `med` = median kr/m² for de sammenlignbare, `diff` = boligens avvik (−0.12 = 12 % under), `ids` = opptil 30 nærmeste i areal.

`sold.json` (annonser som er avsluttet), samme faktafelt som over, pluss
`{status: "solgt"|"borte", soldDate, days, lastPrice, firstPrice, sale}`. `days` = soldDate − pub. `sale`: `null` eller `{price, source, url, checked}`.
`borte` = avsluttet uten at Finn sier «Solgt».

**Sammenlignbar:** samme `type`, samme `sub`, areal innenfor ±20 %, byggeår innenfor ±15 år (begge kjent), nybygg bare mot nybygg. Kandidater: til salgs nå og solgt siste 12 måneder. Området utvides ALDRI. Finn har ikke bydeler for Sandnes, Sola og Randaberg, så der gjelder maks 3 km avstand i stedet for samme `sub`. `lvl` settes ved minst 3 sammenlignbare, ellers `null`. Billig: `diff <= -0.08`. Dyr: `diff >= 0.08`.

`trends.json`: `{dates: [...], series: {"<kom>|<sub eller *>|<grp eller *>": {n: [], sqm: [], new: [], sold: [], cuts: []}}}`
- Én verdi per dag, `null` før kommunens `since` og i hull. `n` til salgs, `sqm` median kr/m² for brukte boliger (null under 5), `new` publisert, `sold` solgt, `cuts` prisnedsettelser.
- Aldri en samlet regionserie: kommunene har ulik startdato.

`market.json`: `{sqmSSB, priceIndex, mortgage, policy}` fra SSB/Norges Bank. Kommuner: 1103 Stavanger, 1108 Sandnes, 1124 Sola, 1127 Randaberg. Prisindeks: region 002 og 008 og TOTAL.

`bilder.json` (lagt inn for hånd, `src/bilder.json`): `{"<nøkkel>": {url, w, h, alt, credit, license, page}}`.

## Tilstand i grenen `data` (`state/`)
`log.json`: `{id: {fakta…, kom, sub, pub, first, seen, prices, status, soldDate, checked, sale}}`, `days.json`: datoer med vellykket innhenting per kommune, `mail.json`: hva som er sendt.

## Ansvar
- Data: `scripts/finn.py`, `ssb.py`, `fetch_data.py`, `backfill.py`, `tests/test_data.py`
- E-post og kjøring: `scripts/mail.py`, `.github/workflows/update.yml`, `tests/test_mail.py`, `README.md`
- Bilder: `src/bilder.json`, `docs/salgspriskilder.md`
- Nettside: resten av `src/`, `index.html`
