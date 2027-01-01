# Kilder til faktisk salgspris

Undersøkt 1. januar 2027 for Stavanger, Sandnes, Sola og Randaberg. Robots.txt og vilkår er lest før innholdet der de finnes. Ingen innlogging, betalingsmur eller sperre er omgått.

## Konklusjon

**Ingen gratis kilde vi fant, tillater at siden henter salgspriser per adresse automatisk.** To kilder kan brukes gratis for hånd, én bolig om gangen, av deg selv med egen innlogging:

1. **Eiendomsregisteret (Kartverket)** er førstevalget. Det er den offisielle kilden, og registeret omfatter tinglyst kjøpesum og dato.
2. **Solgt.no Basis** passer til kontroll. Gratisplanen skal vise siste registrerte salgspris, solgte boliger i kart og fem års historikk.

Vi har ikke sett en konkret salgspris fra regionen, fordi begge krever innlogging. Det finnes derfor **ingen dobbeltsjekkede priseksempler ennå**, og ingen salgspriser er lagt inn.

## Oversikt

| Kilde | Faktisk salgspris? | Automatisk henting | Manuelt oppslag |
|---|---|---|---|
| Eiendomsregisteret (Kartverket) | Ja, ifølge Kartverket, etter innlogging | Nei. Masseuthenting og lagring som datasett er forbudt | Ja, gratis med ID-porten, 20 grunnboksvisninger per innlogging |
| Kartverkets API for grunnbok | Ja | Bare virksomheter med avtale og hjemmel | Nei |
| Solgt.no | Ja, ifølge tjenesten, etter innlogging | Nei. Skraping og masselagring er forbudt uten skriftlig avtale | Ja, gratis konto (Basis) |
| Boligpriser.no | Nei. Viste bare bygningsdata; verdivurdering på SMS koster 59 kr | Ikke relevant | Ikke nyttig |
| DNB Eiendom | Ikke undersøkt | Nei. Vilkårene forbyr roboter og regelmessig kopiering | Ikke undersøkt |
| Krogsveen | Bare samlet statistikk på siden vi så | Ikke relevant | Nei |
| PrivatMegleren | Fant ingen side med salgspriser | Ikke relevant | Nei |
| Nordvik (Stavanger-kontoret) | Fant ingen liste over solgte med pris | Ikke relevant | Nei |
| Aktiv | Fant ingen. Feltet «Solgtpris» finnes i sidekoden, men uten verdi | Ikke relevant | Nei |
| Garanti | Fant ingen | Ikke relevant | Nei |
| Proaktiv | Har filteret «Solgt», men vi så bare prisantydning og totalpris. Solgtvisningen er ikke testet | Ikke avklart | Ikke avklart |
| Meglerhuset Rele | Ukjent, nettstedet svarte ikke | Ikke avklart | Ikke avklart |
| Stavanger Aftenblad, Sandnesposten, Solabladet | Ikke åpnet | Nei. Robots.txt stenger ute KI-tjenester og forbyr tekst- og datautvinning | Du kan lese dem selv. Om de har lister, er ikke kontrollert |
| DN | Ikke åpnet. Søketreff viser at DN skriver om enkelte dyre salg i Stavanger | Nei. Krever avtale | Bare enkeltsaker |
| Data.norge.no | Ingen treff på «salgspris bolig» eller «eiendomsoverdragelser» | – | – |
| Finn, Hjemla, EiendomsMegler 1 | Avklart tidligere | Nei | Bare lenker |

For meglerne gjelder funnene bare de få sidene vi åpnet.

## Det vi kontrollerte

- **Kartverket, innhold:** Oversikten over eiendomsdata nevner «tinglyste eierskifter med tilhørende vederlag (kjøpesum)».
- **Kartverket, regler:** `robots.txt` og `llms.txt` tillater at en KI-assistent slår opp enkelteiendommer brukeren spør om. De forbyr å gå gjennom adresser systematisk og å lagre svarene som datasett.
- **Testoppslag:** Nedre Holmegate 9 i Stavanger ga matrikkelnummer 1103-55/301. De åpne endepunktene viser ikke pris. Opplysninger fra grunnboken må åpnes på eiendomssiden.
- **Solgt.no:** Vilkårene punkt 3 forbyr å «lagre, kopiere eller på annen måte masselagre data» i egne databaser.
- **Boligpriser.no:** Agatveien 11 i Randaberg viste ingen salgspris.

## Slik kan det brukes på siden

1. Ha en lenke til Eiendomsregisteret på hver solgte bolig. Med matrikkelnummer går den rett til eiendommen: `https://eiendomsregisteret.kartverket.no/eiendom/{kommunenr}/{gnr}/{bnr}/{festenr}/{seksjonsnr}`. Ellers lenkes det til forsiden.
2. Logg inn selv og les av kjøpesum og dato. Sammenlign gjerne med Solgt.no.
3. Skriv prisen inn for hånd for de få boligene du faktisk sammenligner med. Lagre den helst bare i din egen nettleser. Ikke bygg en offentlig prisliste av oppslagene, og ikke kopier tall fra Solgt.no inn på siden.
4. Merk alltid prisantydning og salgspris ulikt. Uten kontrollert pris skal det stå «salgspris ukjent».

Vær obs på:
- Tinglysing skjer etter salget, så prisen kan mangle en stund etter at Finn viser «Solgt».
- For borettslag må fellesgjeld holdes utenfor eller legges til likt for alle før boliger sammenlignes.

Skal prisene inn automatisk, må det inngås avtale, for eksempel med Solgt.no (API etter avtale). Pris er ikke undersøkt.

## Kilder

- <https://eiendomsregisteret.kartverket.no/robots.txt> og <https://eiendomsregisteret.kartverket.no/llms.txt>
- <https://www.kartverket.no/api-og-data/eiendomsdata>
- <https://eiendomsregisteret.kartverket.no/hjelp/sok-pa-eiendom> (grensen på 20 visninger er lest via søketreff)
- <https://lovdata.no/dokument/SF/forskrift/2013-12-18-1599>
- <https://solgt.no/vilkar>, <https://solgt.no/priser> og <https://solgt.no/solgte-boliger>
- <https://dnbeiendom.no/om-oss/brukervilkar>
- <https://www.boligpriser.no/bruksvilkaar>
