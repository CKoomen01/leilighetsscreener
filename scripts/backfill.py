"""Bygger state/log.json og state/days.json fra det lokale arkivet over gamle datasett (bare Stavanger).

    python scripts/backfill.py --archive ../arkiv/datasett.git --cache cache/state

Kjøres én gang. Nekter å skrive over en logg som finnes, med mindre --force er satt. Arkivet daterte
kjøringene i UTC, og de datoene beholdes: kveldskjøringer som ble forsinket over midnatt hører til dagen før.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from fetch_data import FEATURES, log, mark_ended, note_price, num, reno_level, save_json, valid_year  # noqa: E402

KOM = "stavanger"
COPY = ["addr", "type", "grp", "own", "price", "total", "debt", "debtEst", "shared", "sqm", "plot", "bed", "rooms", "floor",
        "year", "renYear", "energy", "fac", "lat", "lon", "img", "broker", "rental", "new", "strong", "light", "modern"]


class Archive:
    def __init__(self, path: str):
        self.git = ["git", "--git-dir", path]
        self.proc = subprocess.Popen([*self.git, "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)

    def refs(self) -> list[str]:
        r = subprocess.run([*self.git, "for-each-ref", "--sort=refname", "--format=%(refname)", "refs/heads/snap/"],
                           capture_output=True, text=True, check=True)
        return r.stdout.split()

    def read(self, spec: str):
        self.proc.stdin.write(f"{spec}\n".encode())
        self.proc.stdin.flush()
        head = self.proc.stdout.readline().split()
        if head[-1] == b"missing":
            return None
        raw = self.proc.stdout.read(int(head[2]))
        self.proc.stdout.read(1)
        return json.loads(raw)


def add_snapshot(state: dict, rows: list[dict], history: dict, day: str) -> None:
    """Ett vellykket øyeblikksbilde inn i loggen. Nyeste kjente verdi vinner, historikken slås sammen."""
    for x in rows:
        fid = str(x["id"])
        e = state.setdefault(fid, {"id": fid, "kom": KOM, "first": day, "prices": [], "debtEst": True})
        old_debt = (e.get("debt"), e["debtEst"], e.get("price"))
        for k in COPY:
            if x.get(k) not in (None, "", []):
                e[k] = num(x[k])
        if x.get("debtEst") and old_debt[1] is False and old_debt[2] == e["price"]:
            e["debt"], e["debtEst"] = old_debt[:2]
        for k in ("strong", "light", "modern"):
            e[k] = sorted(set(e.get(k) or []))
        e["year"] = valid_year(e.get("year"))
        e["sub"] = x["sub"].strip()
        e["feat"] = sorted({FEATURES[f"has_{f}"] for f in x.get("feat") or [] if f"has_{f}" in FEATURES})
        e["url"] = x.get("url") or f"https://www.finn.no/realestate/homes/ad.html?finnkode={fid}"
        e["viewings"] = [x["viewing"]] if x.get("viewing") else []
        if x.get("pub"):
            e["pub"] = min(e.get("pub") or x["pub"], x["pub"])
        h = history.get(fid) or {}
        e["first"] = min(e["first"], h.get("first") or day)
        if not e["prices"]:
            e["prices"] = [[d, num(p)] for d, p in h.get("prices") or []]
        note_price(e, day, e["price"])
        if x.get("det"):
            e["det"] = e.get("det") or day
        e["reno"] = reno_level(e["strong"], e["light"], e["modern"], e["year"])
        e["seen"], e["status"] = day, "aktiv"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--archive", default="../arkiv/datasett.git")
    ap.add_argument("--cache", default="cache/state")
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    cache = Path(args.cache)
    if (cache / "log.json").exists() and not args.force:
        log("Loggen finnes allerede. Bruk --force for å bygge den på nytt.")
        return 1

    arc = Archive(args.archive)
    state: dict = {}
    days: set[str] = set()
    used = skipped = 0
    rows: list[dict] = []
    for ref in arc.refs():
        meta = arc.read(f"{ref}:public/meta.json")
        if not meta or meta.get("stale"):
            skipped += 1
            continue
        found = [x for x in arc.read(f"{ref}:public/listings.json") if x["area"] == KOM]
        if not found:
            skipped += 1
            continue
        rows = found
        day = meta["updated"][:10]
        add_snapshot(state, rows, arc.read(f"{ref}:state/history.json") or {}, day)
        days.add(day)
        used += 1
    arc.proc.stdin.close()
    ended = mark_ended(state, KOM, {str(x["id"]) for x in rows})
    save_json(cache / "log.json", state)
    save_json(cache / "days.json", {KOM: sorted(days)})
    log(f"{used} øyeblikksbilder brukt, {skipped} uten nye data. {len(state)} boliger, {ended} avsluttet, "
        f"{len(days)} dager fra {min(days)} til {max(days)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
