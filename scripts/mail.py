"""Sender høyst én samlet e-post per dag om boligene i startfilteret.

Loggen i Actions er offentlig, og det er grenen «data» også:
- Skriv bare antall til loggen, aldri adresser, id-er eller e-postadresser.
- Lagrede boliger ligger i tilstanden bare som nøklede fingeravtrykk.
"""
import argparse
import hashlib
import hmac
import html
import json
import os
import smtplib
import ssl
import sys
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path

SITE = "https://ckoomen01.github.io/leilighetsscreener/"
MAKS = 15
MIN_KVM = 50
SOVEROM = (1, 2)
KOMMUNER = {"stavanger": "Stavanger", "sandnes": "Sandnes", "sola": "Sola", "randaberg": "Randaberg"}


# ---------- Hjelpere ----------

def i_dag():
    """Dagens dato i norsk tid."""
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo("Europe/Oslo")).date().isoformat()
    except Exception:  # Windows uten tidssonedata
        return datetime.now(timezone(timedelta(hours=1))).date().isoformat()


def les(sti, standard):
    try:
        return json.loads(Path(sti).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return standard


def les_tilstand(sti):
    """Manglende fil gir tom tilstand. En ødelagt fil stopper kjøringen, så den ikke blir overskrevet."""
    sti = Path(sti)
    if not sti.exists():
        return {}
    data = json.loads(sti.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("mail.json har feil format")
    return data


def skriv(sti, data):
    sti = Path(sti)
    sti.parent.mkdir(parents=True, exist_ok=True)
    tmp = sti.with_name(sti.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    os.replace(tmp, sti)


def er_tall(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def tall(v):
    return f"{round(v):,}".replace(",", "\u00a0")


def kr(v):
    return f"{tall(v)} kr" if er_tall(v) else "ukjent pris"


def prosent(v):
    return f"{abs(v) * 100:.0f} %"


def norsk_dato(iso):
    try:
        d = date.fromisoformat(str(iso)[:10])
        return f"{d.day}.{d.month}.{d.year}"
    except ValueError:
        return "ukjent dato"


def antall(n, en, flere):
    return f"{n} {en if n == 1 else flere}"


def alle_kommuner_hentet(meta, dag):
    """Samme regel som i update.yml: da gjør ikke kjøringen tre timer senere noe nytt forsøk.

    Feil med kom "*" gjelder bare annonsesidene, og de tas neste dag."""
    feil = meta.get("failed") or []
    return isinstance(feil, list) and meta.get("lastOk") == dag and all(f.get("kom") == "*" for f in feil)


def i_filter(h):
    return er_tall(h.get("sqm")) and h["sqm"] >= MIN_KVM and h.get("bed") in SOVEROM


def les_lagrede(tekst):
    """Godtar en JSON-liste med id-er, eller {"ids": [...]}."""
    if not (tekst or "").strip():
        return []
    try:
        data = json.loads(tekst)
        if isinstance(data, dict):
            data = data.get("ids")
        if not isinstance(data, list):
            raise ValueError
    except ValueError:
        print("LAGREDE har feil format og blir ikke brukt.")
        return []
    return list(dict.fromkeys(str(x).strip() for x in data if isinstance(x, (str, int))))


def lag_nokkel(passord):
    return hashlib.pbkdf2_hmac("sha256", (passord or "").encode(), b"boligscreener-lagrede", 200_000)


def avtrykk(nokkel, *deler):
    return hmac.new(nokkel, json.dumps(deler).encode(), hashlib.sha256).hexdigest()[:32]


# ---------- Hva er nytt siden sist ----------

def finn_endringer(homes, sold, meta, days, tilstand, lagrede, nokkel, dag):
    """Returnerer (innhold, ny tilstand). Endrer ikke `tilstand`."""
    sett = dict(tilstand.get("homes") or {})
    start = dict(tilstand.get("start") or {})
    gamle_start = dict(start)
    for kom in {h.get("kom") for h in homes}:
        if kom and kom not in start and dag in ((days or {}).get(kom) or []):
            start[kom] = dag

    lagret_sett = set(lagrede)
    nye, kutt = [], []
    for h in homes:
        kom = h.get("kom")
        if not i_filter(h) or kom not in start:
            continue
        hid, pris = str(h["id"]), h.get("price")
        if hid not in sett:
            # Boliger som var ute da kommunen ble hentet første gang, er grunnlaget og meldes ikke.
            if kom in gamle_start and (h.get("first") or "") > gamle_start[kom]:
                nye.append(h)
        elif er_tall(pris) and er_tall(sett[hid]) and pris < sett[hid] and hid not in lagret_sett:
            kutt.append((h, sett[hid]))
        if er_tall(pris) or hid not in sett:
            sett[hid] = pris

    # Lagrede boliger: [fingeravtrykk av status, fingeravtrykk av pris]
    gamle = tilstand.get("saved") or {}
    lagret_ny, lagret_endret = {}, []
    aktive = {str(h["id"]): h for h in homes}
    avsluttet = {str(h["id"]): h for h in sold}
    for hid in lagrede:
        k = avtrykk(nokkel, "id", hid)
        h = aktive.get(hid) or avsluttet.get(hid)
        if not h:
            if k in gamle:
                lagret_ny[k] = gamle[k]
            continue
        er_aktiv = hid in aktive
        if er_aktiv:
            status, pris = "aktiv", h.get("price")
        else:
            status, pris = h.get("status") or "borte", (h.get("sale") or {}).get("price")
        spor = [avtrykk(nokkel, hid, "status", status), avtrykk(nokkel, hid, "pris", pris)]
        lagret_ny[k] = spor
        for_ = gamle.get(k)
        if not for_ or for_ == spor:
            continue
        if for_[0] != spor[0]:
            hva = {"aktiv": "Til salgs igjen", "solgt": "Solgt"}.get(status, "Annonsen er avsluttet uten at Finn oppgir salg")
        elif er_aktiv:
            hva = "Ny pris"
        else:
            hva = "Salgsprisen er kjent"
        lagret_endret.append((h, hva, er_aktiv))

    feilet = bool(meta.get("stale") or meta.get("failed"))
    foer = bool(tilstand.get("failed"))
    innhold = {
        "nye": sorted(nye, key=lambda h: (avvik(h) is None, avvik(h) or 0)),
        "kutt": sorted(kutt, key=lambda x: x[0]["price"] / x[1]),
        "lagrede": lagret_endret,
        "feil": feilet and not foer,
        "ordnet": foer and not feilet,
        "hva": [str(f.get("name") or f.get("kom")) for f in meta["failed"]] if isinstance(meta.get("failed"), list) else [],
        "lastOk": meta.get("lastOk"),
    }
    ny = {**tilstand, "v": 1, "homes": sett, "start": start, "saved": lagret_ny, "failed": feilet}
    return innhold, ny


def har_innhold(i):
    return bool(i["nye"] or i["kutt"] or i["lagrede"] or i["feil"] or i["ordnet"])


# ---------- Tekst og HTML ----------

def avvik(h):
    d = (h.get("level") or {}).get("diff")
    return d if er_tall(d) else None


def nivaa(h):
    lv = h.get("level") or {}
    navn = {"billig": "Billig", "normal": "Normal", "dyr": "Dyr"}.get(lv.get("lvl"))
    n = lv.get("n") if er_tall(lv.get("n")) else 0
    grunnlag = antall(n, "sammenlignbar bolig", "sammenlignbare boliger")
    if not navn:
        return f"Ikke vurdert ({grunnlag})"
    d = avvik(h)
    if d is None:
        return f"{navn} ({grunnlag})"
    if round(abs(d) * 100) == 0:
        return f"{navn}: likt med medianen for {grunnlag}"
    return f"{navn}: {prosent(d)} {'under' if d < 0 else 'over'} medianen for {grunnlag}"


def finn_url(h):
    url = str(h.get("url") or "")
    if url.startswith("https://www.finn.no/"):
        return url
    return f"https://www.finn.no/realestate/homes/ad.html?finnkode={h['id']}"


def linjer(h, ekstra=None):
    """Tekstlinjene under adressen. Første element er uthevet når `ekstra` er gitt."""
    total = h.get("total") if er_tall(h.get("total")) else h.get("price")
    if not er_tall(total):
        total = h.get("lastPrice")
    kommune = KOMMUNER.get(h.get("kom"), "")
    if h.get("sub") == kommune or kommune in str(h.get("addr") or ""):
        kommune = None
    fakta = [h.get("sub"), kommune, h.get("type")]
    if er_tall(h.get("sqm")):
        fakta.append(f"{tall(h['sqm'])} m²")
    if er_tall(h.get("bed")):
        fakta.append(f"{h['bed']} soverom")
    pris = f"Totalpris {'ca. ' if h.get('debtEst') else ''}{kr(total)}"
    if er_tall(total) and er_tall(h.get("sqm")) and h["sqm"] > 0:
        pris += f" · {tall(total / h['sqm'])} kr/m²"
    return ([ekstra] if ekstra else []) + [" · ".join(str(f) for f in fakta if f), pris, nivaa(h)]


def prisendring(gammel, ny):
    d = (ny - gammel) / gammel if gammel else 0
    return f"Prisantydning {kr(gammel)} → {kr(ny)} ({'−' if d < 0 else '+'}{abs(d) * 100:.1f} %)".replace(".", ",")


def lagret_tekst(h, hva, er_aktiv):
    if er_aktiv:
        priser = [p[1] for p in h.get("prices") or [] if len(p) > 1 and er_tall(p[1])]
        if hva == "Ny pris" and len(priser) >= 2 and priser[-1] != priser[-2]:
            return f"{hva}. {prisendring(priser[-2], priser[-1])}"
        return f"{hva}. Prisantydning {kr(h.get('price'))}"
    tekst = hva
    if h.get("soldDate"):
        tekst += f" {norsk_dato(h['soldDate'])}" if hva == "Solgt" else f" ({norsk_dato(h['soldDate'])})"
    salg = (h.get("sale") or {}).get("price")
    if er_tall(salg):
        return f"{tekst}. Salgspris {kr(salg)}"
    return f"{tekst}. Siste prisantydning {kr(h.get('lastPrice') or h.get('price'))}. Salgsprisen er ikke kjent"


def seksjoner(i):
    """[(overskrift, [(adresse, url, linjer)], antall utelatt)]"""
    ut = []

    def legg(tittel, rader):
        if rader:
            ut.append((f"{tittel} ({len(rader)})", rader[:MAKS], max(0, len(rader) - MAKS)))

    def rad(h, ekstra=None):
        return (str(h.get("addr") or "Uten adresse"), finn_url(h), linjer(h, ekstra))

    legg("Lagrede boliger", [rad(h, lagret_tekst(h, hva, a)) for h, hva, a in i["lagrede"]])
    legg("Nye boliger", [rad(h, f"Publisert {norsk_dato(h['pub'])}" if h.get("pub") else None) for h in i["nye"]])
    legg("Satt ned i pris", [rad(h, prisendring(g, h["price"])) for h, g in i["kutt"]])
    return ut


def varsler(i):
    ut = []
    if i["feil"]:
        sist = f"Siste dag med fullstendig innhenting var {norsk_dato(i['lastOk'])}. " if i.get("lastOk") else ""
        hva = f" for: {', '.join(i['hva'])}" if i.get("hva") else ""
        ut.append(f"Dagens innhenting fra Finn feilet{hva}. {sist}Du får beskjed når den virker igjen.")
    if i["ordnet"]:
        ut.append("Innhentingen fra Finn virker igjen.")
    return ut


def emne(i, test=False):
    deler = []
    if i["lagrede"]:
        deler.append(antall(len(i["lagrede"]), "endring i lagrede", "endringer i lagrede"))
    if i["nye"]:
        deler.append(antall(len(i["nye"]), "ny bolig", "nye boliger"))
    if i["kutt"]:
        deler.append(f"{len(i['kutt'])} satt ned i pris")
    if i["feil"]:
        deler.append("innhentingen feilet")
    if i["ordnet"]:
        deler.append("innhentingen virker igjen")
    return ("[TEST] " if test else "") + "Boligscreener: " + (", ".join(deler) or "ingen endringer")


def lag_html(i, innledning=None):
    e = lambda v: html.escape(str(v), quote=True)
    b = ['<!doctype html><html lang="nb"><head><meta charset="utf-8">'
         '<meta name="viewport" content="width=device-width,initial-scale=1">'
         '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">'
         '<title>Boligscreener Nord-Jæren</title></head>'
         '<body style="margin:0;padding:16px;font-family:Arial,sans-serif;font-size:15px;line-height:1.5">'
         '<div style="max-width:600px;margin:0 auto">']
    for t in ([innledning] if innledning else []) + varsler(i):
        b.append(f'<p style="margin:0 0 16px">{e(t)}</p>')
    for tittel, rader, rest in seksjoner(i):
        b.append(f'<h2 style="font-size:18px;margin:24px 0 8px">{e(tittel)}</h2>')
        for adresse, url, tekst in rader:
            b.append('<div style="padding:10px 0;border-top:1px solid #8c8c8c">'
                     f'<a href="{e(url)}" style="font-weight:bold">{e(adresse)}</a><br>'
                     + "<br>".join(e(t) for t in tekst) + "</div>")
        if rest:
            b.append(f'<p style="margin:8px 0">og {rest} til</p>')
    if not innledning and not har_innhold(i):
        b.append("<p>Ingen endringer.</p>")
    b.append('<p style="margin:24px 0 0;font-size:13px">Filter: minst 50 m² og 1–2 soverom. '
             'Prisene er prisantydninger, ikke salgspriser.<br>'
             f'<a href="{SITE}">Åpne Boligscreener Nord-Jæren</a></p></div></body></html>')
    return "".join(b)


def lag_tekst(i, innledning=None):
    ut = ([innledning] if innledning else []) + varsler(i)
    for tittel, rader, rest in seksjoner(i):
        ut.append(tittel.upper())
        ut += ["\n".join([adresse, *tekst, url]) for adresse, url, tekst in rader]
        if rest:
            ut.append(f"og {rest} til")
    return "\n\n".join(ut + [SITE])


# ---------- Sending ----------

def hemmeligheter():
    bruker = os.environ.get("GMAIL_USER", "").strip()
    passord = "".join(os.environ.get("GMAIL_APP_PASSWORD", "").split())
    til = os.environ.get("ALERT_TO", "").strip()
    return (bruker, passord, til) if bruker and passord and til else None


def send(hem, tittel, tekst, html_):
    """True når Gmail har tatt imot e-posten. Feilteksten kan inneholde adresser, så bare typen skrives ut."""
    bruker, passord, til = hem
    try:
        m = EmailMessage()
        m["Subject"], m["From"], m["To"] = tittel, bruker, til
        m.set_content(tekst)
        m.add_alternative(html_, subtype="html")
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30, context=ssl.create_default_context()) as s:
            s.login(bruker, passord)
            s.send_message(m)
        return True
    except Exception as feil:
        print(f"E-posten ble ikke sendt ({type(feil).__name__}).")
        return False


TOMT = {"nye": [], "kutt": [], "lagrede": [], "feil": False, "ordnet": False, "lastOk": None}


def main(argv=None):
    p = argparse.ArgumentParser(description="Daglig e-post fra Boligscreener Nord-Jæren")
    p.add_argument("--data", default="public/data")
    p.add_argument("--cache", default="cache/state")
    p.add_argument("--test", action="store_true", help="send en [TEST]-e-post uten å endre tilstanden")
    p.add_argument("--dry-run", metavar="FIL", help="skriv HTML til FIL, ikke send noe")
    p.add_argument("--nytt-forsok-senere", action="store_true",
                   help="vent med alt hvis innhentingen feilet, fordi den prøves igjen senere i dag")
    p.add_argument("--jobb-feilet", metavar="URL", help="send en kort melding om at kjøringen stoppet")
    a = p.parse_args(argv)

    hem = hemmeligheter()
    if not hem and not a.dry_run:
        print("E-post er ikke satt opp (GMAIL_USER, GMAIL_APP_PASSWORD og ALERT_TO). Hopper over.")
        return 0

    if a.jobb_feilet:
        melding = f"Dagens kjøring stoppet med feil. Siden viser siste data som ble publisert. Logg: {a.jobb_feilet}"
        tittel, tekst, html_ = "Boligscreener: kjøringen feilet", lag_tekst(TOMT, melding), lag_html(TOMT, melding)
        if a.dry_run:
            Path(a.dry_run).write_text(html_, encoding="utf-8")
            return 0
        ok = send(hem, tittel, tekst, html_)
        if ok:
            print("Feilmelding sendt.")
        return 0 if ok else 1

    data = Path(a.data)
    homes, sold = les(data / "homes.json", []), les(data / "sold.json", [])
    meta = les(data / "meta.json", {"failed": True})
    days = les(Path(a.cache) / "days.json", {})

    if a.test:
        utvalg = sorted((h for h in homes if i_filter(h)), key=lambda h: (avvik(h) is None, avvik(h) or 0))[:3]
        innhold = {**TOMT, "nye": utvalg}
        innledning = "Dette er en test. Boligene under er eksempler fra dagens data."
        tittel = "[TEST] Boligscreener Nord-Jæren"
    else:
        sti = Path(a.cache) / "mail.json"
        try:
            tilstand = les_tilstand(sti)
        except (OSError, ValueError):
            print("mail.json kan ikke leses. Sender ingenting og lar filen være.")
            return 1
        dag = i_dag()
        if a.nytt_forsok_senere and not alle_kommuner_hentet(meta, dag):
            print("Innhentingen feilet og prøves igjen senere i dag. Ingen e-post nå.")
            return 0
        if tilstand.get("sent") == dag and not a.dry_run:
            print("Dagens e-post er allerede sendt. Nye endringer kommer i morgen.")
            return 0
        lagrede = les_lagrede(os.environ.get("LAGREDE"))
        nokkel = lag_nokkel(hem[1] if hem else "")
        innhold, ny = finn_endringer(homes, sold, meta, days, tilstand, lagrede, nokkel, dag)
        innledning, tittel = None, emne(innhold)

    html_ = lag_html(innhold, innledning)
    if a.dry_run:
        Path(a.dry_run).write_text(html_, encoding="utf-8")
        print(f"Skrev forhåndsvisning. Nye: {len(innhold['nye'])}, satt ned: {len(innhold['kutt'])}.")
        return 0

    if a.test:
        ok = send(hem, tittel, lag_tekst(innhold, innledning), html_)
        if ok:
            print("Test-e-post sendt.")
        return 0 if ok else 1

    if har_innhold(innhold):
        if not send(hem, tittel, lag_tekst(innhold), html_):
            return 1
        ny["sent"] = dag
        print(f"E-post sendt. Nye: {len(innhold['nye'])}, satt ned: {len(innhold['kutt'])}.")
    else:
        print("Ingenting å melde.")
    skriv(sti, ny)
    return 0


if __name__ == "__main__":
    sys.exit(main())
