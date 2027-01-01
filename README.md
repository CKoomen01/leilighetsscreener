# Boligscreener Nord-Jæren

Oversikt over boliger til salgs i Stavanger, Sandnes, Sola og Randaberg: https://ckoomen01.github.io/leilighetsscreener/

- Alle boligtyper. Startfilteret er minst 50 m² og 1–2 soverom, og kan slås av.
- Hver bolig merkes Billig, Normal eller Dyr ut fra kr/m² for sammenlignbare boliger: samme type og bydel, areal innenfor ±20 % og byggeår innenfor ±15 år. Grensene er 8 % under og over medianen. Med færre enn tre sammenlignbare settes ikke noe merke, og området utvides aldri.
- Prishistorikk og avsluttede annonser, slik at du ser hva lignende boliger lå ute for.
- Én samlet e-post per dag når det er noe å melde.

## Datakilder

| Kilde | Brukes til |
|---|---|
| Finn.no | Annonser til salgs og annonser som er avsluttet |
| SSB | Kvadratmeterpris per kommune, prisindeks for brukte boliger, boliglånsrente |
| Norges Bank | Styringsrenten |
| OpenStreetMap | Kart |

### Begrensninger

- Prisene er **prisantydninger, ikke salgspriser**. Salgspris vises bare når den faktisk er kjent.
- Det mangler data for 2.–16. november 2026. Hullet vises som et hull, og ingenting er beregnet for dagene.
- Sandnes, Sola og Randaberg er logget fra januar 2027. Stavanger har lengre historikk.
- «Avsluttet» betyr at annonsen er borte uten at Finn oppgir at boligen er solgt.

### Finns regler

Finns `robots.txt` tillater ikke systematisk automatisert bruk uten samtykke. Eieren kjører innhentingen på egen risiko og i lite omfang: én gang om dagen, minst 1,2 sekunder mellom hver forespørsel, og bare vanlige søkesider og annonsesider. Innhentingen stopper hvis Finn svarer med sperre (403 eller 429). Annonsetekster publiseres ikke.

## Den daglige kjøringen

`.github/workflows/update.yml` starter kl. 04.20 UTC (05.20 norsk vintertid, 06.20 sommertid). GitHub kan starte den noe senere.

1. Loggen hentes fra grenen `data`. Hvis den ikke kan leses, eller loggen mangler, stopper kjøringen før innhenting.
2. `scripts/fetch_data.py` henter annonser og markedsdata.
3. Loggen lagres i grenen `data`. Den blir ikke overskrevet hvis den nye har færre boliger enn den gamle.
4. `scripts/mail.py` sender e-post, og det som er sendt, lagres.
5. Testene kjøres, og siden bygges og publiseres.

Et nytt forsøk starter kl. 07.20 UTC. Det gjør ingenting hvis alle kommunene allerede er hentet den dagen. Ved push til `main` publiseres ny kode med lagrede data, uten innhenting fra Finn.

Kjør manuelt: **Actions > Hent boligdata og publiser > Run workflow**.

Loggen fra 2026 er bygget én gang fra gamle datasett med `scripts/backfill.py`, og må ligge i grenen `data` før første kjøring.

## E-post

E-posten inneholder nye boliger og prisnedsettelser i startfilteret, endringer i lagrede boliger, og beskjed når innhentingen feiler og når den virker igjen. Første kjøring lager bare et utgangspunkt og sender ingen boliger.

Slik settes den opp:

1. Gå til repoet på GitHub og velg **Settings > Secrets and variables > Actions**.
2. Trykk **New repository secret** og legg inn disse tre, med samme verdier som i gymscreener-repoet:

   | Navn | Verdi |
   |---|---|
   | `GMAIL_USER` | Gmail-adressen som sender |
   | `GMAIL_APP_PASSWORD` | App-passordet for kontoen (16 tegn, ikke det vanlige passordet) |
   | `ALERT_TO` | Adressen som skal få e-posten |

   GitHub viser ikke verdien av en hemmelighet etter at den er lagret. Har du ikke app-passordet, lag et nytt på https://myaccount.google.com/apppasswords.
3. Valgfritt: Legg inn `LAGREDE` for å få beskjed når lagrede boliger blir solgt eller endrer pris. Kopier listen fra «Lagret» på siden. Den må limes inn på nytt når du lagrer flere boliger.
4. Test oppsettet: **Actions > Hent boligdata og publiser > Run workflow**, kryss av for test-e-post og start. Testen henter ikke nye data, og krever at den daglige kjøringen har gått minst én gang.

Mangler en av de tre første, hoppes e-posten over, og resten kjører som vanlig. Lagrede boliger skrives aldri til loggen, og i grenen `data` ligger de bare som fingeravtrykk.

## Kjøre lokalt

```bash
npm install
pip install -r scripts/requirements.txt

# Liten innhenting
python scripts/fetch_data.py --out public/data --cache cache/state --max-details 20 --max-sold 20 --time-budget 5
# Beregn på nytt uten å hente noe
python scripts/fetch_data.py --out public/data --cache cache/state --offline

npm run dev

# Forhåndsvis e-posten uten å sende
python scripts/mail.py --dry-run epost.html
python scripts/mail.py --test --dry-run epost.html   # med eksempelboliger

# Tester
python -m unittest discover -s tests -p "test_*.py"
npm test
```

## Mapper

| Mappe | Innhold |
|---|---|
| `scripts/` | Innhenting, beregning og e-post (Python) |
| `src/` | Nettsiden (React, Vite og Tailwind) |
| `public/data/` | Datafilene siden leser. Lages av `fetch_data.py` og ligger ikke i `main` |
| `cache/` | Lokal kopi av grenen `data`: `state/` (logg og tilstand) og `public/` (siste datasett) |
| `tests/` | Tester |
| `docs/` | Spesifikasjon og notater |

## Flere funksjoner

- **Ukens:** ny utgave hver søndag, laget av dataene for de sju hele dagene før.
- **Lagret:** egne svar (ja, kanskje, nei), visningsplan med kalenderfil, og sammenligning av så mange boliger du vil.
- **På hver bolig:** forhandlingsrom, varsel når boligen er lagt ut på nytt, andre boliger i gaten og spørsmål til megler. Regelbaserte spørsmål vises alltid. KI-spørsmål bruker din egen Gemini-nøkkel.
- **Bydeler og Utvikling:** hva et beløp gir i hver bydel, og beste tid å kjøpe.

### Felles liste

Koden ligger i `deling/` (Cloudflare Worker med KV). Innholdet krypteres i nettleseren, og nøkkelen finnes bare i invitasjonslenken. Tjenesten er satt opp, og adressen står i `src/config.js`. Slik settes den opp på nytt:

1. `npx wrangler kv namespace create LISTER`, og lim inn id-en i `deling/wrangler.toml`.
2. `npx wrangler deploy` i `deling/`.
3. Sett adressen i `src/config.js`.
