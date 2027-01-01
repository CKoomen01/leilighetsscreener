"""Henter og beregner alle data til Boligscreener Nord-Jæren. Kontrakt: docs/SPESIFIKASJON.md.

    python scripts/fetch_data.py --out public/data --cache cache/state
    python scripts/fetch_data.py --offline        # bare beregn på nytt fra loggen

Kilder: Finn.no (søke- og annonsesider), SSB og Norges Bank. Loggen i --cache slettes aldri.
"""
from __future__ import annotations

import argparse
import datetime as dt
import html as htmlmod
import json
import math
import os
import re
import statistics
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import finn  # noqa: E402
import ssb  # noqa: E402

KOMMUNER = [
    {"id": "stavanger", "name": "Stavanger", "location": "1.20012.20196", "nr": "1103", "subs": True},
    {"id": "sandnes", "name": "Sandnes", "location": "1.20012.20195", "nr": "1108"},
    {"id": "sola", "name": "Sola", "location": "1.20012.20205", "nr": "1124"},
    {"id": "randaberg", "name": "Randaberg", "location": "1.20012.20206", "nr": "1127"},
]
REGIONS = ["002", "008", "TOTAL"]  # Stavanger, Agder og Rogaland uten Stavanger, hele landet

TYPE_GROUP = {
    "Leilighet": "leil",
    "Rekkehus": "smahus", "Tomannsbolig": "smahus", "Andre": "smahus",
    "Enebolig": "ene", "Gårdsbruk/Småbruk": "ene", "Hytte": "ene",
}
NOT_HOMES = ("tomt", "garasje", "parkering", "næring", "industri", "kontor")

# Ord i annonseteksten som sier noe om standard. Bare treffene lagres, aldri teksten.
RENO_STRONG = [
    "oppussingsobjekt", "renoveringsobjekt", "oppussingsprosjekt", "behov for oppussing", "behov for renovering",
    "trenger oppussing", "trenger renovering", "oppgraderingsbehov", "moderniseringsbehov", "originalstand",
    "original standard", "opprinnelig standard", "håndverkerdrøm", "totalrenovering",
    "må pusses opp", "behov for modernisering", "dødsbo", "renoveringsbehov", "rehabiliteringsbehov",
]
RENO_LIGHT = [
    "behov for oppgradering", "noe oppgradering", "enkel standard", "eldre standard", "oppfriskning",
    "potensial for oppgradering", "mulighet for oppgradering", "oppgraderingspotensial", "slitt",
    "tidstypisk", "behov for vedlikehold", "vedlikeholdsbehov", "påkostning", "eget preg",
]
MODERN = [
    "nyoppusset", "totalrenovert", "nyrenovert", "pusset opp", "oppusset", "påkostet", "moderne",
    "nytt kjøkken", "nytt bad", "nyere kjøkken", "nyere bad", "innflyttingsklar", "nøkkelferdig", "høy standard",
]
# Søkesidens koder for fasiliteter, brukt når annonsesiden ikke er lest (nybygg)
FEATURES = {
    "has_balcony": "Balkong/Terrasse", "has_garage": "Garasje/P-plass", "has_parking": "Garasje/P-plass",
    "has_elevator": "Heis", "has_fireplace": "Peis/Ildsted", "has_view": "Utsikt", "has_hiking_terrain": "Turterreng",
    "has_broadband": "Bredbåndstilknytning", "has_shared_laundry": "Fellesvaskeri",
    "has_janitor_service": "Vaktmester-/vektertjeneste",
}

# Felt som går til siden. Alt annet i loggen er intern tilstand.
FACTS = ["id", "kom", "sub", "addr", "type", "grp", "own", "price", "total", "debt", "debtEst", "shared", "sqm", "plot",
         "bed", "rooms", "floor", "year", "renYear", "energy", "fac", "lat", "lon", "img", "broker", "pub", "first",
         "prices", "viewing", "reno", "strong", "light", "modern", "rental", "new", "url"]

CHEAP, DEAR = -0.08, 0.08
MIN_COMPS, MAX_IDS = 3, 30
SQM_SPAN, YEAR_SPAN = 0.20, 15
NEAR_KM = 3.0
KOM_NAME = {k["id"]: k["name"] for k in KOMMUNER}
RECHECK_DAYS, GIVE_UP_DAYS = 7, 60


def log(*a):
    print(*a, flush=True)


# ── Dato og filer ────────────────────────────────────────────────────────
def to_local(t: dt.datetime) -> dt.datetime:
    """Norsk tid uten tidssonedatabase: sommertid fra siste søndag i mars til siste i oktober, kl. 01 UTC."""
    t = t.astimezone(dt.timezone.utc)

    def last_sunday(month):
        d = dt.datetime(t.year, month, 31, 1, tzinfo=dt.timezone.utc)
        return d - dt.timedelta(days=(d.weekday() + 1) % 7)

    return t.astimezone(dt.timezone(dt.timedelta(hours=2 if last_sunday(3) <= t < last_sunday(10) else 1)))


def local_date(value) -> str | None:
    """Norsk dato fra ISO-tekst eller millisekunder."""
    if not value:
        return None
    try:
        if isinstance(value, (int, float)):
            t = dt.datetime.fromtimestamp(value / 1000, dt.timezone.utc)
        else:
            t = dt.datetime.fromisoformat(re.sub(r"(\.\d{6})\d+", r"\1", value).replace("Z", "+00:00"))
            if t.tzinfo is None:
                return t.date().isoformat()
        return to_local(t).date().isoformat()
    except (ValueError, OverflowError, OSError):
        return None


def today_local() -> str:
    return to_local(dt.datetime.now(dt.timezone.utc)).date().isoformat()


def add_days(d: str, n: int) -> str:
    return (dt.date.fromisoformat(d) + dt.timedelta(days=n)).isoformat()


def days_between(a: str, b: str) -> int:
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days


def load_json(path: Path, fallback):
    """Manglende fil gir fallback. En ødelagt fil stopper kjøringen, så loggen aldri overskrives med tomt."""
    if not path.exists():
        return fallback
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path: Path, obj, pretty=False):
    """Skriver til en midlertidig fil og bytter, så leserne aldri ser en halv fil."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1 if pretty else None,
                              separators=None if pretty else (",", ":")), encoding="utf-8")
    for attempt in range(10):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:  # OneDrive eller antivirus holder filen et øyeblikk
            if attempt == 9:
                raise
            time.sleep(0.5)


def num(v):
    """Heltall når tallet er helt, ellers inntil fire desimaler."""
    if isinstance(v, float):
        return int(v) if v.is_integer() else round(v, 4)
    return v


def amount(o):
    v = o.get("amount") if isinstance(o, dict) else None
    return num(v) if isinstance(v, (int, float)) and v > 0 else None


def strip_html(s: str) -> str:
    s = re.sub(r"<br\s*/?>|</p>|</li>", "\n", s or "")
    s = htmlmod.unescape(re.sub(r"<[^>]+>", " ", s))
    return re.sub(r"\s+", " ", s).strip()


# ── Fra Finn til fakta ───────────────────────────────────────────────────
def words(text: str) -> dict:
    low = text.lower()
    return {"strong": sorted(k for k in RENO_STRONG if k in low), "light": sorted(k for k in RENO_LIGHT if k in low),
            "modern": sorted(k for k in MODERN if k in low)}


def reno_level(strong, light, modern, year) -> str:
    if strong:
        old = (year or 2000) < 1975
        return "total" if ("totalrenovering" in strong or "dødsbo" in strong or (old and len(strong) >= 2)) else "middels"
    if light and not any(m in modern for m in ("nyoppusset", "totalrenovert", "nyrenovert", "innflyttingsklar")):
        return "lett"
    return "ingen"


def valid_year(y):
    return y if isinstance(y, int) and 1600 <= y <= dt.date.today().year + 6 else None


def extract_details(ad: dict) -> dict:
    """Fakta fra annonsesiden. Teksten leses bare i minnet for å finne standardord."""
    price = ad.get("price") or {}
    texts = [ad.get("title") or "", ad.get("summaryUnsafe") or ""]
    texts += [g.get("textUnsafe") or "" for g in ad.get("generalText") or []]
    texts += [p.get("content") or "" for p in ad.get("propertyInfo") or []]
    text = strip_html("\n".join(texts))
    low = text.lower()
    years = [int(y) for y in re.findall(r"(?:pusset opp|oppusset|renovert|rehabilitert|nytt bad|nytt kjøkken)[^.]{0,40}?((?:19[89]|20[0-3])\d)", low)]
    years = [y for y in years if y <= dt.date.today().year]
    return {
        "debt": num(price.get("collectiveDebt") or 0),
        "total": num(price.get("total")) or None,
        "shared": num((ad.get("sharedCost") or {}).get("amount")) or None,
        "floor": ad.get("floor"),
        "rooms": ad.get("rooms"),
        "bed": ad.get("bedrooms"),
        "year": valid_year(ad.get("constructionYear")),
        "renYear": valid_year(ad.get("renovatedYear")) or (max(years) if years else None),
        "energy": (ad.get("energyLabel") or {}).get("class"),
        "fac": ad.get("facilities") or [],
        "rental": bool(ad.get("lettingUnit")) or bool(re.search(
            r"utleiedel|utleieenhet|hybel med egen inngang|leilighet i underetasje|sokkelleilighet|utleiemulighet", low)),
        **words(text),
    }


def is_new(doc: dict) -> bool:
    return doc.get("main_search_key") == "SEARCH_ID_REALESTATE_NEWBUILDINGS" or (doc.get("ad_type") or 1) != 1


def is_sold_doc(doc: dict) -> bool:
    return "sold" in (doc.get("flags") or []) or any(l.get("id") == "sold" for l in doc.get("labels") or [])


def build_listing(doc: dict, kom: str, sub: str) -> dict | None:
    """Fakta fra ett kort på søkesiden. None for prosjekter uten én pris, «kommer for salg», garasjer og tomter."""
    price = amount(doc.get("price_suggestion"))
    ar = doc.get("area_range") or {}
    sqm = ar.get("size_from") or ar.get("size_to")
    ptype = (doc.get("property_type_description") or "").strip()
    if doc.get("type") != "realestate" or not doc.get("id") or not price or not sqm or sqm < 12 \
            or any(w in ptype.lower() for w in NOT_HOMES):
        return None
    total = amount(doc.get("price_total")) or price
    own = (doc.get("owner_type_description") or "").strip()
    # Totalpris = prisantydning + fellesgjeld + omkostninger. Anslag til annonsesiden er lest.
    omk = price * 0.025 + 1300 if own.startswith("Selveier") else 6000
    debt = max(0, round((total - price - omk) / 1000) * 1000)
    coords = doc.get("coordinates") or {}
    fid = str(doc["id"])
    feats = doc.get("features") or []
    url = doc.get("canonical_url") or f"{finn.BASE}{finn.AD_PATH}?finnkode={fid}"
    return {
        "id": fid, "kom": kom, "sub": sub, "addr": doc.get("location") or "",
        "type": ptype, "grp": TYPE_GROUP.get(ptype, "smahus"), "own": own,
        "price": price, "total": total, "debt": debt if debt >= 20000 else 0, "debtEst": True,
        "shared": amount(doc.get("price_shared_cost")), "sqm": num(sqm),
        "plot": num((doc.get("area_plot") or {}).get("size")) or None, "bed": doc.get("number_of_bedrooms"),
        "lat": round(coords["lat"], 5) if coords.get("lat") else None,
        "lon": round(coords["lon"], 5) if coords.get("lon") else None,
        "img": (doc.get("image") or {}).get("url") or (doc.get("image_urls") or [None])[0],
        "broker": doc.get("organisation_name") or "",
        "pub": local_date(doc.get("timestamp")),
        "viewings": [v for v in doc.get("viewing_times") or [] if isinstance(v, str)],
        "rental": "has_rental_unit" in feats, "new": is_new(doc), "url": url,
        "feat": sorted({FEATURES[f] for f in feats if f in FEATURES}),
        **words(doc.get("heading") or ""),
    }


# ── Loggen ───────────────────────────────────────────────────────────────
def note_price(e: dict, day: str, price) -> None:
    p = e.setdefault("prices", [])
    if price and (not p or p[-1][1] != price):
        p.append([day, price])


def note_listing(state: dict, lst: dict, day: str, sold_label: bool = False) -> dict:
    """Legger inn dagens kort i loggen. Fakta fra annonsesiden beholdes når kortet ikke har dem."""
    e = state.setdefault(lst["id"], {"first": day, "prices": []})
    new = {k: v for k, v in lst.items() if v is not None}
    if e.get("pub"):
        new["pub"] = e["pub"] if e.get("pubOk") else min(e["pub"], new.get("pub") or e["pub"])
    if e.get("det"):
        for k in ("strong", "light", "modern"):
            new[k] = sorted(set(e.get(k) or []) | set(new[k]))
        new["rental"] = bool(e.get("rental") or new["rental"])
        if not e.get("debtEst"):
            new.pop("debt"), new.pop("debtEst")
    e.update(new)
    note_price(e, day, lst["price"])
    e["seen"] = day
    if not sold_label:
        e["status"] = "aktiv"
        for k in ("soldDate", "checked"):
            e.pop(k, None)
    elif e.get("status") in (None, "aktiv"):
        e["status"] = "ukjent"  # merket solgt i søket: annonsesiden gir datoen
    e["reno"] = reno_level(e["strong"], e["light"], e["modern"], e.get("year"))
    return e


def note_details(e: dict, obj: dict, day: str) -> None:
    """Legger fakta og første publisering fra annonsesiden inn i loggen."""
    d = extract_details(obj["ad"])
    for k in ("total", "shared", "floor", "rooms", "year", "renYear", "energy", "fac"):
        if d[k] not in (None, "", []):
            e[k] = d[k]
    if not e.get("bed") and d["bed"]:
        e["bed"] = d["bed"]
    e["debt"], e["debtEst"] = d["debt"], False
    e["rental"] = bool(e.get("rental") or d["rental"])
    for k in ("strong", "light", "modern"):
        e[k] = sorted(set(e.get(k) or []) | set(d[k]))
    e["reno"] = reno_level(e["strong"], e["light"], e["modern"], e.get("year"))
    plays = [local_date(h.get("broadcasted")) for h in (obj.get("meta") or {}).get("history") or [] if h.get("mode") == "PLAY"]
    if any(plays):
        e["pub"], e["pubOk"] = min(p for p in plays if p), True
    e["det"], e["detPrice"] = day, e["price"]


def sold_date(obj: dict) -> str | None:
    """Salgsdatoen, bare når Finn faktisk sier solgt (`occurred` finnes også på usolgte)."""
    disp = (obj.get("meta") or {}).get("disposed") or {}
    return local_date(disp.get("occurred")) if disp.get("value") is True else None


def note_ended(e: dict, obj: dict | None, day: str) -> None:
    """Resultatet av å slå opp en avsluttet annonse. obj er None når siden er borte."""
    e["checked"] = day
    if obj:
        note_details(e, obj, day)
        when = sold_date(obj)
        said = ((obj.get("meta") or {}).get("disposed") or {}).get("value") is True or obj["ad"].get("disposed") is True
        if said:
            e["status"], e["soldDate"] = "solgt", when or e["seen"]
            return
    e["status"] = "borte"


def mark_ended(state: dict, kom: str, present: set[str]) -> int:
    """Annonser som ikke var med i dagens vellykkede søk. Kalles aldri etter et mislykket søk."""
    n = 0
    for e in state.values():
        if e["kom"] == kom and e["status"] == "aktiv" and e["id"] not in present:
            e["status"] = "borte" if e.get("new") else "ukjent"  # nybygg har sider vi ikke henter
            n += 1
    return n


def sold_queue(state: dict, day: str) -> list[dict]:
    """Ubesøkte avsluttede annonser først (nyeste først), så ukentlig ny sjekk av uavklarte i 60 dager."""
    fresh = [e for e in state.values() if e["status"] == "ukjent"]
    again = [e for e in state.values() if e["status"] == "borte" and not e.get("new") and e.get("checked")
             and days_between(e["checked"], day) >= RECHECK_DAYS and days_between(e["seen"], day) <= GIVE_UP_DAYS]
    return sorted(fresh, key=lambda e: e["seen"], reverse=True) + sorted(again, key=lambda e: e["checked"])


# ── Søk ──────────────────────────────────────────────────────────────────
def scan_problem(got: int, stated: int, usable: int, prev: int | None) -> str | None:
    """Hvorfor et søk ikke kan stoles på, eller None. prev = antall til salgs sist, når det er ferskt nok."""
    if not got or not stated:
        return "tomt søk"
    if got < stated * 0.95 - 1:
        return f"fikk {got} av {stated} kort"
    if prev and prev >= 20 and usable < prev * 0.6:
        return f"bare {usable} boliger mot {prev} sist"
    return None


def scan_kommune(k: dict, delay: float) -> tuple[list[tuple[dict, str]], dict]:
    """Alle kort i kommunen med bydel, og tellingene fra Finn."""
    first = finn.search_page(k["location"], 1, delay)
    match, stated = finn.counts(first)
    found: dict[str, tuple[dict, str]] = {}
    subs = finn.sub_locations(first, k["location"]) if k.get("subs") else []
    if k.get("subs") and not subs:
        raise finn.FetchError("bydelene mangler i søket")
    if subs:
        for value, name, hits in subs:
            if hits:
                docs, _ = finn.search_all(value, delay)
                for d in docs:
                    found.setdefault(str(d.get("id")), (d, name))
    else:
        docs, _ = finn.search_all(k["location"], delay, first)
        for d in docs:
            found.setdefault(str(d.get("id")), (d, k["name"]))
    cards = list(found.values())
    return cards, {"match": match, "stated": stated, "got": len(cards),
                   "projects": sum(d.get("type") == "realestate_project" for d, _ in cards)}


def scan(k: dict, state: dict, days: dict, day: str, delay: float, retry_wait: float = 90) -> dict:
    """Søker i én kommune og oppdaterer loggen hvis søket er helt. Returnerer info, med `reason` ved feil."""
    done = [d for d in days.get(k["id"], []) if d <= day]
    fresh = bool(done) and days_between(done[-1], day) <= 3
    prev = sum(e["kom"] == k["id"] and e["status"] == "aktiv" for e in state.values()) if fresh else None
    reason = ""
    for attempt in range(3):
        if attempt:
            log(f"  {k['name']}: {reason}. Prøver igjen om litt")
            time.sleep(retry_wait * attempt)
        try:
            cards, info = scan_kommune(k, delay)
        except finn.FetchError as e:
            reason = str(e)
            continue
        rows = [(build_listing(d, k["id"], sub), is_sold_doc(d)) for d, sub in cards]
        rows = [(l, s) for l, s in rows if l]
        info["usable"] = sum(not s for _, s in rows)
        reason = scan_problem(info["got"], info["stated"], info["usable"], prev)
        if reason:
            continue
        before = set(state)
        for lst, sold in rows:
            note_listing(state, lst, day, sold)
        info["new"] = len(set(state) - before)
        info["ended"] = mark_ended(state, k["id"], {l["id"] for l, _ in rows})
        days[k["id"]] = sorted(set(days.get(k["id"], [])) | {day})
        return info
    return {"reason": reason}


# ── Prisnivå ─────────────────────────────────────────────────────────────
def per_sqm(e: dict) -> float | None:
    return e["total"] / e["sqm"] if e.get("total") and e.get("sqm") else None


def near(a: dict, b: dict) -> bool:
    """Sandnes, Sola og Randaberg har ingen bydeler hos Finn. Der må boligene ligge innenfor NEAR_KM av hverandre."""
    if a["sub"] != KOM_NAME[a["kom"]]:
        return a["sub"] == b["sub"]
    if not all((a.get("lat"), a.get("lon"), b.get("lat"), b.get("lon"))):
        return False
    dy = (a["lat"] - b["lat"]) * 111.2
    dx = (a["lon"] - b["lon"]) * 111.3 * math.cos(math.radians(a["lat"]))
    return math.hypot(dx, dy) <= NEAR_KM


def comparables(e: dict, pool: list[dict]) -> list[dict]:
    """Samme type, samme bydel (eller innenfor 3 km der bydel mangler), areal ±20 %, byggeår ±15 år, nybygg bare mot nybygg. Utvides aldri."""
    if not e.get("year"):
        return []
    return [c for c in pool if c["id"] != e["id"] and c["type"] == e["type"] and c["kom"] == e["kom"] and near(e, c)
            and bool(c.get("new")) == bool(e.get("new")) and c.get("year") and abs(c["year"] - e["year"]) <= YEAR_SPAN
            and abs(c["sqm"] - e["sqm"]) <= e["sqm"] * SQM_SPAN + 1e-9 and per_sqm(c)]


def level(e: dict, pool: list[dict]) -> dict:
    comps = sorted(comparables(e, pool), key=lambda c: (abs(c["sqm"] - e["sqm"]), c["id"]))
    out = {"lvl": None, "med": None, "diff": None, "n": len(comps), "ids": [c["id"] for c in comps[:MAX_IDS]]}
    if len(comps) >= MIN_COMPS:
        med = statistics.median(per_sqm(c) for c in comps)
        diff = round(per_sqm(e) / med - 1, 9)  # ellers havner nøyaktig 8 % på feil side
        out.update(med=round(med), diff=round(diff, 3), lvl="billig" if diff <= CHEAP else "dyr" if diff >= DEAR else "normal")
    return out


def drop_double_new(homes: list[dict]) -> list[dict]:
    """Et prosjekt med én ledig bolig ligger ofte ute både som prosjekt og som enkeltbolig. Behold enkeltboligen."""
    def key(e):
        return e["kom"], e["price"], e["sqm"], round(e.get("lat") or 0, 3), round(e.get("lon") or 0, 3)

    single = {key(e) for e in homes if e.get("new") and "/projectsingle/" in e["url"]}
    return [e for e in homes if not (e.get("new") and "/project/" in e["url"] and key(e) in single)]


# ── Utdata ───────────────────────────────────────────────────────────────
def public(e: dict) -> dict:
    out = {k: e[k] for k in FACTS if e.get(k) is not None}
    if not out.get("shared"):
        out.pop("shared", None)  # 0 betyr at annonsen ikke oppgir noe
    if not out.get("fac"):
        out["fac"] = e.get("feat") or []
    return out


def home_row(e: dict, now_iso: str) -> dict:
    out = public(e)
    coming = [v for v in e.get("viewings") or [] if v >= now_iso]
    if coming:
        out["viewing"] = min(coming)
        out["viewings"] = sorted(set(coming))
    return out


def sold_row(e: dict) -> dict:
    out = public(e)
    when = e.get("soldDate") if e["status"] == "solgt" else None
    out.update(status=e["status"], soldDate=when, seen=e["seen"],
               days=max(0, days_between(e["pub"], when)) if when and e.get("pub") else None,
               firstPrice=e["prices"][0][1], lastPrice=e["prices"][-1][1], sale=e.get("sale"))
    return out


def relisted(state: dict) -> dict:
    """Brukte boliger som er lagt ut på nytt: {ny id: {id, pub, seen, price}} for forrige annonse.

    Strengt med vilje, fordi flere like leiligheter kan ha samme adresse: samme adresse med husnummer, type,
    areal, soverom og etasje, pris innenfor 20 %, og forrige annonse borte før den nye kom. Solgte teller ikke."""
    groups: dict = {}
    for e in state.values():
        addr = re.sub(r"\s+", " ", e.get("addr") or "").strip().lower()
        if not e.get("new") and re.search(r"\d", addr.split(",")[0]):
            groups.setdefault((e["kom"], addr, e["type"], round(e["sqm"])), []).append(e)
    out = {}
    for items in groups.values():
        items.sort(key=lambda e: (e["first"], e["id"]))
        for i, e in enumerate(items):
            for old in reversed(items[:i]):
                same = all(old.get(k) is None or e.get(k) is None or old[k] == e[k] for k in ("floor", "bed"))
                ratio = e["prices"][0][1] / old["prices"][-1][1]
                if same and old["status"] in ("borte", "ukjent") and old["seen"] < e["first"] and 0.8 <= ratio <= 1.25:
                    prev = out.get(old["id"])
                    out[e["id"]] = {"id": old["id"], "pub": (prev or {}).get("pub") or old.get("pub") or old["first"],
                                    "seen": old["seen"], "price": old["prices"][-1][1]}
                    break
    return out


def date_range(a: str, b: str) -> list[str]:
    return [add_days(a, i) for i in range(days_between(a, b) + 1)]


def gaps(ok: set, dates: list[str]) -> list[list[str]]:
    out: list[list[str]] = []
    for i, d in enumerate(dates):
        if d in ok:
            continue
        if out and i and out[-1][1] == dates[i - 1]:
            out[-1][1] = d
        else:
            out.append([d, d])
    return out


def last_date(days: dict, today: str) -> str:
    """Siste dag i seriene: i dag hvis noe lyktes i dag, ellers i går, så en pågående stans vises som hull."""
    newest = max((v[-1] for v in days.values() if v), default=today)
    return max(newest, add_days(today, -1)) if newest <= today else newest


def trends(state: dict, days: dict, today: str) -> dict:
    since = {k: v[0] for k, v in days.items() if v}
    if not since:
        return {"dates": [], "series": {}}
    dates = date_range(min(since.values()), last_date(days, today))
    at = {d: i for i, d in enumerate(dates)}
    size = len(dates)
    groups: dict[str, list[dict]] = {}
    for e in state.values():
        if e["kom"] in since:
            for sub in ("*", e["sub"]):
                for grp in ("*", e["grp"]):
                    groups.setdefault(f"{e['kom']}|{sub}|{grp}", []).append(e)
    series = {}
    for key, items in sorted(groups.items()):
        kom = key.split("|")[0]
        ok = set(days[kom])
        n, new, sold, cuts = [0] * size, [0] * size, [0] * size, [0] * size
        sq: list[list[float]] = [[] for _ in dates]
        unknown = set()
        for e in items:
            until = min(e["seen"], e.get("soldDate") or e["seen"])
            extra = e["total"] - e["price"]
            j = 0
            for i in range(at[e["first"]], at.get(until, -1) + 1):
                while j + 1 < len(e["prices"]) and e["prices"][j + 1][0] <= dates[i]:
                    j += 1
                n[i] += 1
                if not e.get("new"):  # nybygg er dyrere og ville flyttet medianen når andelen endres
                    sq[i].append((e["prices"][j][1] + extra) / e["sqm"])
            # Publiseringsdatoen er sikker når annonsesiden er lest eller annonsen dukket opp etter at loggen startet
            if e.get("pub") in at and (e.get("pubOk") or e["first"] > since[kom]):
                new[at[e["pub"]]] += 1
            if e["status"] == "solgt" and e.get("soldDate") in at:
                sold[at[e["soldDate"]]] += 1
            if e["status"] == "ukjent":  # kan være solgt rundt dagen den forsvant: da er dagstallet ikke kjent
                unknown.update(add_days(e["seen"], x) for x in range(-2, 2))
            for a, b in zip(e["prices"], e["prices"][1:]):
                if b[1] < a[1] and b[0] in at:
                    cuts[at[b[0]]] += 1
        row = {"n": [], "sqm": [], "new": [], "sold": [], "cuts": []}
        for i, d in enumerate(dates):
            good = d in ok
            row["n"].append(n[i] if good else None)
            row["sqm"].append(round(statistics.median(sq[i])) if good and len(sq[i]) >= 5 else None)
            row["new"].append(new[i] if good else None)
            row["sold"].append(sold[i] if good and d not in unknown else None)
            # Første dag og første dag etter et hull samler opp flere dagers endringer
            row["cuts"].append(cuts[i] if good and i and dates[i - 1] in ok else None)
        series[key] = row
    return {"dates": dates, "series": series}


def market_data(prev: dict) -> dict:
    """Offisielle tall. En kilde som svikter, beholder forrige verdi."""
    m = dict(prev)
    for key, get in {
        "sqmSSB": lambda: ssb.sqm_price_by_municipality([k["nr"] for k in KOMMUNER]),
        "priceIndex": lambda: ssb.price_index(REGIONS),
        "mortgage": ssb.mortgage_rate,
        "policy": ssb.policy_rate,
    }.items():
        try:
            got = get()
            if got:
                m[key] = got
        except Exception as e:  # noqa: BLE001
            log(f"  ! {key}: {type(e).__name__}, beholder forrige")
    return m


def write_outputs(out: Path, state: dict, days: dict, market: dict, failed: list, projects: dict, today: str) -> dict:
    now = dt.datetime.now(dt.timezone.utc)
    active = drop_double_new([e for e in state.values() if e["status"] == "aktiv"])
    active.sort(key=lambda e: (e.get("pub") or "", e["id"]), reverse=True)
    sold = [e for e in state.values() if e["status"] == "solgt"]
    year_ago = add_days(today, -365)
    pool = active + [e for e in sold if e["soldDate"] >= year_ago]
    now_iso = now.isoformat(timespec="seconds").replace("+00:00", "Z")
    again = relisted(state)
    homes = [{**home_row(e, now_iso), "level": level(e, pool), **({"relist": again[e["id"]]} if e["id"] in again else {})} for e in active]
    ended = sorted((e for e in state.values() if e["status"] in ("solgt", "borte")),
                   key=lambda e: (e.get("soldDate") or e["seen"], e["id"]), reverse=True)

    ok = {k: set(v) for k, v in days.items() if v}
    since = {k: min(v) for k, v in ok.items()}
    dates = date_range(min(since.values()), last_date(days, today)) if since else []
    all_ok = {d for d in dates if all(d in ok[k] for k in ok if since[k] <= d)}
    last_ok = max(all_ok, default=None)
    meta = {
        "updated": now.isoformat(timespec="minutes"),
        "lastOk": last_ok,
        "stale": bool(failed) or not last_ok or last_ok < add_days(today, -1),
        "count": len(homes),
        "sold": len(sold),
        "unchecked": sum(e["status"] == "ukjent" for e in state.values()),
        "gaps": gaps(all_ok, dates),
        "failed": failed,
        "kommuner": [{"id": k["id"], "name": k["name"], "since": since[k["id"]], "lastOk": max(ok[k["id"]]),
                      "count": sum(h["kom"] == k["id"] for h in homes),
                      "gaps": gaps(ok[k["id"]], [d for d in dates if d >= since[k["id"]]]),
                      **({"projects": projects[k["id"]]} if k["id"] in projects else {})}
                     for k in KOMMUNER if k["id"] in since],
    }
    save_json(out / "homes.json", homes)
    save_json(out / "sold.json", [sold_row(e) for e in ended])
    save_json(out / "trends.json", trends(state, days, today))
    save_json(out / "market.json", market)
    save_json(out / "meta.json", meta, pretty=True)
    return meta


# ── Hovedløp ─────────────────────────────────────────────────────────────
def read_ads(queue: list[dict], use, limit: int, deadline: float, delay: float, save, label: str) -> str | None:
    """Leser annonsesider én og én. Returnerer grunnen hvis Finn stoppet oss."""
    ok = bad = 0
    for e in queue[:limit]:
        if time.time() > deadline:
            log("  tidsbudsjettet er brukt, resten tas neste gang")
            break
        try:
            obj = finn.ad_page(e["id"], delay)
        except finn.FetchError:
            bad += 1
            if bad >= 5:
                log("  ! fem sider på rad kunne ikke leses, stopper")
                save()
                return "annonsesidene kunne ikke leses"
            continue
        except finn.Blocked as err:
            save()
            return f"sperret ({err})"
        bad = 0
        use(e, obj)
        ok += 1
        if ok % 25 == 0:
            save()
            log(f"  {ok} {label}")
    save()
    log(f"  ferdig: {ok} {label}, {max(0, len(queue) - ok)} igjen")
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="public/data")
    ap.add_argument("--cache", default="cache/state")
    ap.add_argument("--max-details", type=int, default=600, help="maks annonsesider for boliger til salgs")
    ap.add_argument("--max-sold", type=int, default=300, help="maks annonsesider for avsluttede annonser")
    ap.add_argument("--delay", type=float, default=finn.MIN_DELAY, help="pause i sekunder, minst 1,2")
    ap.add_argument("--time-budget", type=float, default=60, help="maks minutter mot Finn")
    ap.add_argument("--offline", action="store_true", help="bare beregn på nytt, ingen henting")
    args = ap.parse_args()

    out, cache = Path(args.out), Path(args.cache)
    state: dict = load_json(cache / "log.json", {})
    days: dict = load_json(cache / "days.json", {})
    market: dict = load_json(cache / "market.json", {})
    projects: dict = load_json(cache / "projects.json", {})
    today = today_local()
    failed: list[dict] = []

    def save():
        save_json(cache / "log.json", state)
        save_json(cache / "days.json", days)

    if not args.offline:
        deadline = time.time() + args.time_budget * 60
        blocked = None
        for k in KOMMUNER:
            if blocked:
                failed.append({"kom": k["id"], "name": k["name"], "reason": blocked})
                continue
            try:
                info = scan(k, state, days, today, args.delay)
            except finn.Blocked as e:
                blocked = f"sperret ({e})"
                info = {"reason": blocked}
            if info.get("reason"):
                log(f"! {k['name']}: {info['reason']}. Beholder forrige data")
                failed.append({"kom": k["id"], "name": k["name"], "reason": info["reason"]})
                continue
            projects[k["id"]] = info["projects"]
            save()
            log(f"{k['name']}: {info['usable']} boliger, {info['projects']} prosjekter, {info['new']} nye, {info['ended']} borte "
                f"(Finn: {info['match']} treff i {info['stated']} kort, lest {info['got']})")
        save_json(cache / "projects.json", projects)

        if not blocked:
            todo = [e for e in state.values() if e["status"] == "aktiv" and not e.get("new") and e["seen"] == today
                    and e.get("detTry") != today and (not e.get("pubOk") or e.get("detPrice") != e["price"])]
            todo.sort(key=lambda e: (bool(e.get("det")), e["first"]), reverse=False)

            def use_detail(e, obj):
                e["detTry"] = today
                if obj:
                    note_details(e, obj, today)

            log(f"Annonsesider: {len(todo)} trengs")
            blocked = read_ads(todo, use_detail, args.max_details, deadline, args.delay, save, "annonser lest")
        if not blocked:
            queue = sold_queue(state, today)
            log(f"Avsluttede annonser: {len(queue)} å sjekke")
            blocked = read_ads(queue, lambda e, obj: note_ended(e, obj, today), args.max_sold, deadline, args.delay, save, "avsluttede sjekket")
        if blocked and not failed:
            failed.append({"kom": "*", "name": "Annonsesidene", "reason": blocked})
        log(f"{finn.request_count()} forespørsler til Finn")

    if not args.offline or not market:
        market = market_data(market)
        save_json(cache / "market.json", market)
    meta = write_outputs(out, state, days, market, failed, projects, today)
    log(f"Ferdig: {meta['count']} til salgs, {meta['sold']} solgt, {meta['unchecked']} avsluttede ikke sjekket, "
        f"{len(failed)} feil")
    return 0


if __name__ == "__main__":
    sys.exit(main())
