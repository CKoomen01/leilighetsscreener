"""Henter boligannonser fra Finn.no, skånsomt.

Bare to sidetyper brukes: søkesiden og annonsesiden for boliger til salgs. Kallene går
ett og ett med minst 1,2 s pause. Svarer Finn 403 eller 429, stopper all henting for
resten av kjøringen. Sperren blir aldri forsøkt omgått.

Sidene inneholder data i React Router sitt «turbo-stream»-format, som dekodes her.
"""
from __future__ import annotations

import json
import random
import re
import time
from urllib.parse import urljoin, urlsplit

import requests

BASE = "https://www.finn.no"
SEARCH_PATH = "/realestate/homes/search.html"
AD_PATH = "/realestate/homes/ad.html"
ALLOWED_PATHS = (SEARCH_PATH, AD_PATH)
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml",
    "Accept-Language": "nb-NO,nb;q=0.9,no;q=0.8,en;q=0.5",
}
MIN_DELAY = 1.2  # sekunder mellom forespørsler, kan ikke settes lavere
MAX_PAGE = 50  # Finn viser maks 50 sider à 50 annonser per søk

_session = requests.Session()
_session.headers.update(HEADERS)
_STREAM_RE = re.compile(r'streamController\.enqueue\(("(?:[^"\\]|\\.)*")\)', re.S)
_state = {"last": 0.0, "blocked": None, "requests": 0}


class Blocked(Exception):
    """Finn svarte 403/429. Ingen flere forespørsler i denne kjøringen."""


class FetchError(Exception):
    """Siden kunne ikke hentes eller tolkes (nettfeil, 5xx, uventet innhold)."""


def request_count() -> int:
    return _state["requests"]


def _wait(delay: float) -> None:
    pause = max(delay, MIN_DELAY)
    pause += random.uniform(0, pause * 0.6)
    left = _state["last"] + pause - time.monotonic()
    if left > 0:
        time.sleep(left)


def _get(url: str, delay: float):
    if _state["blocked"]:
        raise Blocked(_state["blocked"])
    if urlsplit(url).path not in ALLOWED_PATHS:
        raise ValueError(f"Ikke en tillatt side: {url}")
    _wait(delay)
    try:
        r = _session.get(url, timeout=30, allow_redirects=False)
    finally:
        _state["last"] = time.monotonic()
        _state["requests"] += 1
    if r.status_code in (403, 429):
        _state["blocked"] = f"HTTP {r.status_code}"
        raise Blocked(_state["blocked"])
    return r


def get_html(url: str, delay: float = MIN_DELAY, retries: int = 3) -> str | None:
    """HTML for siden, None når siden ikke finnes (404/410 eller flyttet til en annen sidetype)."""
    err = ""
    for attempt in range(retries):
        if attempt:
            time.sleep(10 * attempt)
        try:
            r = _get(url, delay)
            if r.is_redirect:
                target = urljoin(url, r.headers.get("location") or "")
                parts = urlsplit(target)
                if parts.netloc != urlsplit(BASE).netloc or parts.path not in ALLOWED_PATHS:
                    return None  # f.eks. prosjektsider: dem henter vi ikke
                r = _get(target, delay)
        except requests.RequestException as e:
            err = type(e).__name__
            continue
        if r.status_code == 200:
            r.encoding = "utf-8"
            return r.text
        if r.status_code in (404, 410):
            return None
        err = f"HTTP {r.status_code}"
    raise FetchError(err or "ukjent feil")


def decode_stream(html: str):
    """Dekoder React Router turbo-stream (flat liste med referanser) til vanlige objekter."""
    chunks = _STREAM_RE.findall(html)
    if not chunks:
        return None
    raw = "".join(json.loads(c) for c in chunks)
    arr = json.loads(raw.split("\n")[0])
    memo: dict[int, object] = {}

    def dec(i):
        if not isinstance(i, int) or i < 0:
            return None
        if i in memo:
            return memo[i]
        v = arr[i]
        if isinstance(v, dict):
            o: dict = {}
            memo[i] = o
            for k, vi in v.items():
                o[dec(int(k[1:]))] = dec(vi)
            return o
        if isinstance(v, list):
            if v and isinstance(v[0], str):  # spesialtyper (dato, promise ...)
                memo[i] = None
                return None
            lst: list = []
            memo[i] = lst
            lst.extend(dec(x) for x in v)
            return lst
        memo[i] = v
        return v

    return dec(0)


def search_page(location: str, page: int, delay: float = MIN_DELAY) -> dict:
    """Én side med boliger til salgs. Finns egen standardrekkefølge (nyeste først)."""
    html = get_html(f"{BASE}{SEARCH_PATH}?location={location}&page={page}", delay)
    try:
        res = decode_stream(html or "")["loaderData"]["routes/realestate/search/search"]["results"]
        res["metadata"]["paging"]
    except (KeyError, TypeError, IndexError, ValueError) as e:
        raise FetchError("uventet innhold på søkesiden") from e
    return res


def sub_locations(results: dict, location: str) -> list[tuple[str, str, int]]:
    """Underområder (bydeler) for et område, fra filtertreet i søkeresultatet."""
    def walk(items):
        for it in items or []:
            if it.get("value") == location:
                return [(c["value"], c["display_name"].strip(), c.get("hits") or 0) for c in it.get("filter_items") or []]
            found = walk(it.get("filter_items"))
            if found:
                return found
        return None

    for f in results.get("filters") or []:
        if f.get("name") == "location":
            return walk(f.get("filter_items")) or []
    return []


def counts(results: dict) -> tuple[int, int]:
    """(treff, grupper). Treff teller hver enhet i nybyggprosjekter; grupper er antall kort i søket."""
    size = results["metadata"].get("result_size") or {}
    match = int(size.get("match_count") or 0)
    return match, int(size.get("group_count") or match)


def search_all(location: str, delay: float = MIN_DELAY, first: dict | None = None) -> tuple[list[dict], int]:
    """Alle kort i et område og antallet Finn selv oppgir."""
    first = first or search_page(location, 1, delay)
    last = int((first["metadata"].get("paging") or {}).get("last") or 1)
    docs = list(first.get("docs") or [])
    for p in range(2, min(last, MAX_PAGE) + 1):
        docs += search_page(location, p, delay).get("docs") or []
    return docs, counts(first)[1]


def ad_page(finnkode: str, delay: float = MIN_DELAY) -> dict | None:
    """objectData ({ad, meta, ...}) for en annonse, None når den ikke finnes lenger."""
    html = get_html(f"{BASE}{AD_PATH}?finnkode={finnkode}", delay)
    if html is None:
        return None
    try:
        obj = decode_stream(html)["loaderData"]["routes/realestate/item/homes-ad"]["objectData"]
        obj["ad"]["price"]
    except (KeyError, TypeError, IndexError, ValueError) as e:
        raise FetchError("uventet innhold på annonsesiden") from e
    return obj
