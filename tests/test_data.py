"""Tester for datadelen. Kjøres med: python -m unittest tests.test_data (ingen nettilgang)."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import backfill  # noqa: E402
import fetch_data as fd  # noqa: E402
import finn  # noqa: E402

KOM = {"id": "sandnes", "name": "Sandnes", "location": "1.20012.20195", "nr": "1108"}


def home(i, **kw):
    e = {"id": str(i), "kom": "stavanger", "sub": "Hinna", "type": "Leilighet", "grp": "leil", "price": 4_000_000,
         "total": 4_000_000, "sqm": 80, "year": 2000, "new": False, "status": "aktiv", "first": "2026-10-01",
         "seen": "2026-10-10", "pub": "2026-10-01", "prices": [["2026-10-01", 4_000_000]], "url": "u"}
    return {**e, **kw}


def doc(i, price=4_000_000, **kw):
    d = {"type": "realestate", "id": str(i), "main_search_key": "SEARCH_ID_REALESTATE_HOMES", "ad_type": 1,
         "heading": "Hemmelig tittel, oppussingsobjekt", "location": f"Gata {i}", "price_suggestion": {"amount": price},
         "price_total": {"amount": price + 100_000}, "area_range": {"size_from": 70, "size_to": 70},
         "property_type_description": "Leilighet", "owner_type_description": "Selveier", "timestamp": 1798800000000,
         "canonical_url": f"https://www.finn.no/realestate/homes/ad.html?finnkode={i}"}
    return {**d, **kw}


def page(docs, groups=None, last=1):
    return {"docs": docs, "filters": [], "metadata": {
        "paging": {"last": last}, "result_size": {"match_count": 999, "group_count": len(docs) if groups is None else groups}}}


def ad(value, occurred="2026-12-31T23:30:00+00:00", **kw):
    a = {"title": "Hemmelig tittel", "price": {"suggestion": 1, "total": 4_200_000, "collectiveDebt": 50_000},
         "constructionYear": 1980, "disposed": value, "generalText": [{"textUnsafe": "Lang tekst med <b>nytt bad</b> fra 2019"}]}
    return {"ad": {**a, **kw}, "meta": {"disposed": {"value": value, "occurred": occurred}, "history": [
        {"mode": "PAUSE", "broadcasted": "2026-09-01T10:00:00+02:00"},
        {"mode": "PLAY", "broadcasted": "2026-10-05T10:00:00.123456789+02:00"},
        {"mode": "PLAY", "broadcasted": "2026-11-05T10:00:00+01:00"}]}}


class Comparables(unittest.TestCase):
    def ids(self, e, pool):
        return [c["id"] for c in fd.comparables(e, pool)]

    def test_rule_and_edges(self):
        e = home(1)
        pool = [e, home(2, sqm=64, year=1985), home(3, sqm=96, year=2015), home(4, sqm=63), home(5, sqm=97),
                home(6, year=1984), home(7, year=2016), home(8, type="Rekkehus"), home(9, sub="Gausel"),
                home(10, new=True), home(11, kom="sandnes"), home(12, year=None)]
        self.assertEqual(self.ids(e, pool), ["2", "3"])

    def test_never_widened(self):
        e = home(1)
        lv = fd.level(e, [e, home(2), home(3)] + [home(i, sub="Gausel") for i in range(10, 40)])
        self.assertEqual((lv["lvl"], lv["med"], lv["diff"], lv["n"]), (None, None, None, 2))

    def test_distance_where_finn_has_no_districts(self):
        k = {"kom": "sandnes", "sub": "Sandnes", "lon": 5.73}
        pool = [home(2, **k, lat=58.87), home(3, **k, lat=58.89), home(4, **{**k, "lon": None}, lat=58.85)]
        self.assertEqual(self.ids(home(1, **k, lat=58.85), pool), ["2"])

    def test_missing_year(self):
        lv = fd.level(home(1, year=None), [home(i) for i in range(2, 9)])
        self.assertEqual((lv["lvl"], lv["n"], lv["ids"]), (None, 0, []))

    def test_new_only_against_new(self):
        pool = [home(i) for i in range(2, 9)] + [home(i, new=True) for i in range(20, 23)]
        self.assertEqual(fd.level(home(1, new=True), pool)["n"], 3)

    def test_thresholds(self):
        pool = [home(i) for i in (2, 3, 4)]
        for total, want in ((3_680_000, "billig"), (3_690_000, "normal"), (4_310_000, "normal"), (4_320_000, "dyr")):
            self.assertEqual(fd.level(home(1, total=total), pool)["lvl"], want, total)

    def test_ids_are_nearest_and_capped(self):
        lv = fd.level(home(1), [home(i, sqm=80 + (i % 16)) for i in range(2, 50)])
        self.assertEqual((lv["n"], len(lv["ids"])), (48, 30))
        self.assertEqual(lv["ids"][0], "16")

    def test_sold_older_than_a_year_is_left_out(self):
        state = {str(i): home(i, status="solgt", soldDate=d) for i, d in ((2, "2026-09-01"), (3, "2026-09-02"), (4, "2025-09-01"))}
        state["1"] = home(1)
        with tempfile.TemporaryDirectory() as t:
            fd.write_outputs(Path(t), state, {"stavanger": ["2026-10-01"]}, {}, [], {}, "2026-10-01")
            homes = json.loads((Path(t) / "homes.json").read_text(encoding="utf-8"))
        self.assertEqual(homes[0]["level"]["n"], 2)


class Relisted(unittest.TestCase):
    def run_rule(self, **new):
        old = home(1, addr="Gata 1, Stavanger", floor=2, bed=2, status="borte", seen="2026-10-10", pub="2026-09-01")
        e = home(2, **{"addr": "Gata 1,  stavanger", "floor": 2, "bed": 2, "first": "2026-10-20", "prices": [["2026-10-20", 3_800_000]], **new})
        return fd.relisted({"1": old, "2": e})

    def test_same_home(self):
        self.assertEqual(self.run_rule(), {"2": {"id": "1", "pub": "2026-09-01", "seen": "2026-10-10", "price": 4_000_000}})

    def test_other_homes_in_the_building_do_not_count(self):
        for diff in ({"floor": 3}, {"bed": 1}, {"sqm": 70}, {"first": "2026-10-10"}, {"new": True}, {"addr": "Gata 2, Stavanger"},
                     {"prices": [["2026-10-20", 8_000_000]]}):
            self.assertEqual(self.run_rule(**diff), {}, diff)

    def test_address_without_number_and_sold_do_not_count(self):
        a, b = home(1, addr="Stavanger", status="borte"), home(2, addr="Stavanger", first="2026-10-20")
        self.assertEqual(fd.relisted({"1": a, "2": b}), {})
        a, b = home(1, addr="Gata 1", status="solgt", soldDate="2026-10-10"), home(2, addr="Gata 1", first="2026-10-20")
        self.assertEqual(fd.relisted({"1": a, "2": b}), {})


class Trends(unittest.TestCase):
    DAYS = {"stavanger": ["2026-10-01", "2026-10-02", "2026-10-05", "2026-10-06"], "sandnes": ["2026-10-06"]}

    def series(self, items, key="stavanger|*|*"):
        t = fd.trends({e["id"]: e for e in items}, self.DAYS, "2026-10-06")
        return t["dates"], t["series"][key]

    def test_gap_is_null_everywhere(self):
        dates, s = self.series([home(i, seen="2026-10-06") for i in range(1, 7)])
        self.assertEqual(dates[2:4], ["2026-10-03", "2026-10-04"])
        for name in s:
            self.assertEqual(s[name][2:4], [None, None], name)
        self.assertEqual(s["n"], [6, 6, None, None, 6, 6])

    def test_null_before_since(self):
        _, s = self.series([home(1, kom="sandnes", first="2026-10-06", seen="2026-10-06")], "sandnes|*|*")
        self.assertEqual(s["n"], [None] * 5 + [1])

    def test_median_needs_five(self):
        self.assertEqual(self.series([home(i, seen="2026-10-06") for i in range(1, 5)])[1]["sqm"], [None] * 6)
        self.assertEqual(self.series([home(i, seen="2026-10-06") for i in range(1, 6)])[1]["sqm"][0], 50_000)

    def test_new_builds_do_not_move_the_median(self):
        items = [home(i, seen="2026-10-06") for i in range(5)] + [home(i, seen="2026-10-06", new=True, total=9_000_000) for i in range(10, 30)]
        s = self.series(items)[1]
        self.assertEqual((s["sqm"][0], s["n"][0]), (50_000, 25))

    def test_cut_after_gap_is_not_dated(self):
        p = [["2026-10-01", 4_000_000], ["2026-10-02", 3_900_000], ["2026-10-05", 3_800_000], ["2026-10-06", 3_850_000]]
        self.assertEqual(self.series([home(1, seen="2026-10-06", prices=p)])[1]["cuts"], [None, 1, None, None, None, 0])

    def test_old_price_used_on_old_days(self):
        p = [["2026-10-01", 5_000_000], ["2026-10-05", 4_000_000]]
        s = self.series([home(i, seen="2026-10-06", prices=p) for i in range(5)])[1]
        self.assertEqual(s["sqm"], [62_500, 62_500, None, None, 50_000, 50_000])

    def test_sold_unknown_while_unchecked(self):
        s = self.series([home(1, seen="2026-10-01", status="solgt", soldDate="2026-10-01"),
                         home(2, seen="2026-10-06", status="ukjent")])[1]
        self.assertEqual(s["sold"][0], 1)
        self.assertIsNone(s["sold"][5])

    def test_ongoing_stop_shows_as_gap(self):
        t = fd.trends({"1": home(1)}, {"stavanger": ["2026-10-01"]}, "2026-10-04")
        self.assertEqual(t["dates"][-1], "2026-10-03")
        self.assertEqual(fd.gaps({"2026-10-01"}, t["dates"]), [["2026-10-02", "2026-10-03"]])


class Log(unittest.TestCase):
    def add(self, state, d, day, **kw):
        return fd.note_listing(state, fd.build_listing(d, "sandnes", "Sandnes"), day, **kw)

    def test_price_log(self):
        st = {}
        for day, p in (("2026-10-01", 5), ("2026-10-02", 5), ("2026-10-03", 4), ("2026-10-04", 5)):
            e = self.add(st, doc(1, p * 1_000_000), day)
        self.assertEqual(e["prices"], [["2026-10-01", 5_000_000], ["2026-10-03", 4_000_000], ["2026-10-04", 5_000_000]])
        self.assertEqual((e["first"], e["seen"]), ("2026-10-01", "2026-10-04"))

    def test_details_survive_next_scan_and_no_text_is_stored(self):
        st = {}
        self.add(st, doc(1), "2026-12-01")
        fd.note_details(st["1"], ad(False), "2026-12-01")
        e = self.add(st, doc(1), "2026-12-02")
        self.assertEqual((e["debt"], e["debtEst"], e["year"], e["pub"]), (50_000, False, 1980, "2026-10-05"))
        self.assertIn("nytt bad", e["modern"])
        self.assertEqual(e["strong"], ["oppussingsobjekt"])
        self.assertNotIn("Hemmelig", json.dumps(st))
        self.assertNotIn("Lang tekst", json.dumps(st))

    def test_not_homes(self):
        for d in (doc(1, type="realestate_project"), doc(1, 0), doc(1, property_type_description="Garasje/Parkering"),
                  doc(1, area_range=None)):
            self.assertIsNone(fd.build_listing(d, "sola", "Sola"))

    def test_back_on_market(self):
        st = {}
        self.add(st, doc(1), "2026-10-01")
        fd.note_ended(st["1"], ad(True), "2026-10-02")
        self.assertEqual(self.add(st, doc(1), "2026-10-05")["status"], "aktiv")
        self.assertNotIn("soldDate", st["1"])

    def test_damaged_log_is_not_replaced(self):
        with tempfile.TemporaryDirectory() as t:
            p = Path(t) / "log.json"
            p.write_text("{", encoding="utf-8")
            with self.assertRaises(ValueError):
                fd.load_json(p, {})


class Sold(unittest.TestCase):
    def test_needs_value_true(self):
        e = home(1, seen="2026-12-30")
        fd.note_ended(e, ad(False), "2027-01-01")
        self.assertEqual(e["status"], "borte")
        row = fd.sold_row(e)
        self.assertIsNone(row["soldDate"])
        self.assertIsNone(row["days"])

    def test_sold_uses_norwegian_date_and_first_play(self):
        e = home(1, seen="2026-12-30")
        fd.note_ended(e, ad(True), "2027-01-02")
        row = fd.sold_row(e)
        self.assertEqual((row["status"], row["soldDate"], row["pub"], row["days"], row["sale"]),
                         ("solgt", "2027-01-01", "2026-10-05", 88, None))

    def test_page_gone(self):
        e = home(1)
        fd.note_ended(e, None, "2027-01-02")
        self.assertEqual((e["status"], e["checked"]), ("borte", "2027-01-02"))

    def test_queue(self):
        st = {e["id"]: e for e in (
            home(1, status="ukjent", seen="2026-12-01"), home(2, status="ukjent", seen="2026-12-20"),
            home(3, status="borte", seen="2026-12-01", checked="2026-12-25"),
            home(4, status="borte", seen="2026-12-01", checked="2026-12-26"),
            home(5, status="borte", seen="2026-11-01", checked="2026-12-01"),
            home(6, status="borte", seen="2026-12-20", new=True), home(7, status="solgt"), home(8))}
        self.assertEqual([e["id"] for e in fd.sold_queue(st, "2027-01-01")], ["2", "1", "3"])


class Scan(unittest.TestCase):
    def setUp(self):
        self.state, self.days = {}, {}
        self.run_scan([doc(i) for i in range(30)], "2026-12-01")

    def run_scan(self, docs, day, **kw):
        with mock.patch.object(finn, "search_page", return_value=page(docs, **kw)), mock.patch.object(fd, "log"):
            return fd.scan(KOM, self.state, self.days, day, 0, retry_wait=0)

    def active(self):
        return sum(e["status"] == "aktiv" for e in self.state.values())

    def test_good_scan_marks_ended(self):
        info = self.run_scan([doc(i) for i in range(28)], "2026-12-02")
        self.assertEqual((info["ended"], self.active()), (2, 28))

    def test_fewer_than_finn_says(self):
        self.assertIn("reason", self.run_scan([doc(i) for i in range(28)], "2026-12-02", groups=60))
        self.assertEqual((self.active(), self.days["sandnes"]), (30, ["2026-12-01"]))

    def test_far_fewer_than_yesterday(self):
        self.assertIn("reason", self.run_scan([doc(i) for i in range(10)], "2026-12-02"))
        self.assertEqual(self.active(), 30)

    def test_low_count_is_accepted_after_some_days(self):
        self.assertNotIn("reason", self.run_scan([doc(i) for i in range(10)], "2026-12-06"))

    def test_empty(self):
        self.assertIn("reason", self.run_scan([], "2026-12-02"))
        self.assertEqual(self.active(), 30)

    def test_network_error_keeps_state(self):
        with mock.patch.object(finn, "search_page", side_effect=finn.FetchError("HTTP 500")) as m, mock.patch.object(fd, "log"):
            info = fd.scan(KOM, self.state, self.days, "2026-12-02", 0, retry_wait=0)
        self.assertEqual((info["reason"], m.call_count, self.active()), ("HTTP 500", 3, 30))

    def test_sold_label_is_not_for_sale(self):
        self.run_scan([doc(i) for i in range(29)] + [doc(29, flags=["sold"])], "2026-12-02")
        self.assertEqual(self.state["29"]["status"], "ukjent")


class FinnClient(unittest.TestCase):
    def setUp(self):
        self.old = dict(finn._state)
        finn._state.update(last=0.0, blocked=None, requests=0)
        self.addCleanup(lambda: finn._state.update(self.old))

    def test_block_stops_everything(self):
        with mock.patch.object(finn, "_wait"), \
                mock.patch.object(finn._session, "get", return_value=mock.Mock(status_code=429)) as get:
            for _ in range(3):
                with self.assertRaises(finn.Blocked):
                    finn.ad_page("1")
            self.assertEqual(get.call_count, 1)

    def test_only_two_page_types(self):
        for path in ("/realestate/project/ad.html", "/realestate/homes/map", "/"):
            with self.assertRaises(ValueError):
                finn.get_html(finn.BASE + path)

    def test_no_redirect_to_other_page_types(self):
        r = mock.Mock(status_code=302, is_redirect=True, headers={"location": "/realestate/project/ad.html?finnkode=1"})
        with mock.patch.object(finn, "_wait"), mock.patch.object(finn._session, "get", return_value=r) as get:
            self.assertIsNone(finn.ad_page("1"))
            self.assertEqual(get.call_count, 1)

    def test_pause_cannot_go_below_minimum(self):
        finn._state["last"] = 100.0
        with mock.patch.object(finn.time, "monotonic", return_value=100.0), mock.patch.object(finn.time, "sleep") as sleep:
            finn._wait(0)
        self.assertGreaterEqual(sleep.call_args[0][0], 1.2)


class Backfill(unittest.TestCase):
    ROW = {"id": "9", "area": "stavanger", "sub": "Hinna", "addr": "Gata 9", "type": "Leilighet", "grp": "leil", "price": 5.0e6,
           "total": 5.1e6, "debt": 27000.0, "debtEst": True, "sqm": 70, "pub": "2026-10-12", "strong": [], "light": [],
           "modern": [], "title": "Hemmelig", "desc": "Hemmelig", "sharedIncl": "Hemmelig", "feat": ["elevator"]}

    def test_merges_history_without_text(self):
        st = {}
        backfill.add_snapshot(st, [self.ROW], {"9": {"first": "2026-10-12", "prices": [["2026-10-12", 5.2e6], ["2026-10-13", 5.0e6]]}}, "2026-10-13")
        backfill.add_snapshot(st, [{**self.ROW, "price": 4.9e6, "year": 1990, "pub": "2026-12-20"}], {}, "2026-12-20")
        e = st["9"]
        self.assertEqual(e["prices"], [["2026-10-12", 5200000], ["2026-10-13", 5000000], ["2026-12-20", 4900000]])
        self.assertEqual((e["first"], e["seen"], e["pub"], e["year"], e["feat"]), ("2026-10-12", "2026-12-20", "2026-10-12", 1990, ["Heis"]))
        self.assertNotIn("Hemmelig", json.dumps(st))


if __name__ == "__main__":
    unittest.main()
