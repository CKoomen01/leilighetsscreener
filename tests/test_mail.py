"""Tester for scripts/mail.py. Sender aldri ekte e-post: smtplib er alltid erstattet."""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import mail  # noqa: E402

HEM = {"GMAIL_USER": "avsender@example.com", "GMAIL_APP_PASSWORD": "hemmelig passord", "ALERT_TO": "mottaker@example.com"}


def bolig(hid, **felt):
    return {"id": hid, "kom": "stavanger", "sub": "Storhaug", "addr": f"Testveien {hid}", "type": "Leilighet",
            "grp": "leil", "price": 3_000_000, "total": 3_100_000, "sqm": 62, "bed": 2, "first": "2027-01-01",
            "pub": "2027-01-01", "prices": [["2027-01-01", 3_000_000]],
            "level": {"lvl": "billig", "med": 55_000, "diff": -0.09, "n": 7},
            "url": f"https://www.finn.no/realestate/homes/ad.html?finnkode={hid}", **felt}


class FalskSMTP:
    sendt = []
    feil = False

    def __init__(self, *a, **k):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def login(self, *a):
        if FalskSMTP.feil:
            raise mail.smtplib.SMTPAuthenticationError(535, b"avsender@example.com avvist")

    def send_message(self, m):
        FalskSMTP.sendt.append(m)


class MailTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.rot = Path(tmp.name)
        (self.rot / "data").mkdir()
        (self.rot / "state").mkdir()
        FalskSMTP.sendt, FalskSMTP.feil = [], False
        for p in (mock.patch.object(mail.smtplib, "SMTP_SSL", FalskSMTP), mock.patch.dict(os.environ, HEM)):
            p.start()
            self.addCleanup(p.stop)
        os.environ.pop("LAGREDE", None)
        self.utskrift = ""

    def kjor(self, dag, homes, *flagg, sold=(), stale=False, days=None):
        d = self.rot / "data"
        (d / "homes.json").write_text(json.dumps(homes), encoding="utf-8")
        (d / "sold.json").write_text(json.dumps(list(sold)), encoding="utf-8")
        (d / "meta.json").write_text(json.dumps({"stale": stale, "lastOk": "2027-01-01"}), encoding="utf-8")
        days = {k: [dag] for k in mail.KOMMUNER} if days is None else days
        (self.rot / "state/days.json").write_text(json.dumps(days), encoding="utf-8")
        ut = io.StringIO()
        FalskSMTP.sendt = []
        with mock.patch.object(mail, "i_dag", return_value=dag), contextlib.redirect_stdout(ut), contextlib.redirect_stderr(ut):
            kode = mail.main(["--data", str(d), "--cache", str(self.rot / "state"), *flagg])
        self.utskrift += ut.getvalue()
        return kode

    def tilstand(self):
        return json.loads((self.rot / "state/mail.json").read_text(encoding="utf-8"))

    def html(self):
        self.assertEqual(len(FalskSMTP.sendt), 1)
        return FalskSMTP.sendt[0].get_body(("html",)).get_content()

    def test_forste_kjoring_er_grunnlag(self):
        self.assertEqual(self.kjor("2027-01-01", [bolig(str(i)) for i in range(300)]), 0)
        self.assertEqual(FalskSMTP.sendt, [])
        self.assertEqual(len(self.tilstand()["homes"]), 300)

    def test_ny_bolig_meldes_en_gang(self):
        self.kjor("2027-01-01", [bolig("1")])
        to = [bolig("1"), bolig("2", first="2027-01-02")]
        self.kjor("2027-01-02", to)
        h = self.html()
        self.assertIn("Testveien 2", h)
        self.assertNotIn("Testveien 1<", h)
        for tekst in ("Storhaug", "Stavanger", "Leilighet", "62 m²", "2 soverom", "3\u00a0100\u00a0000 kr",
                      "50\u00a0000 kr/m²", "Billig: 9 % under medianen for 7 sammenlignbare boliger", "finnkode=2"):
            self.assertIn(tekst, h)
        self.kjor("2027-01-03", to)
        self.assertEqual(FalskSMTP.sendt, [])

    def test_hoyst_en_epost_per_dag_og_ingenting_gaar_tapt(self):
        self.kjor("2027-01-01", [bolig("1")])
        to = [bolig("1"), bolig("2", first="2027-01-02")]
        self.kjor("2027-01-02", to)
        tre = to + [bolig("3", first="2027-01-02")]
        self.kjor("2027-01-02", tre)
        self.assertEqual(FalskSMTP.sendt, [])
        self.kjor("2027-01-03", tre)
        self.assertIn("Testveien 3", self.html())

    def test_ny_kommune_er_grunnlag(self):
        self.kjor("2027-01-01", [bolig("1")], days={"stavanger": ["2027-01-01"]})
        sandnes = bolig("2", kom="sandnes", sub="Ganddal", first="2027-01-05")
        # Delvis hentet kommune gir verken varsel eller grunnlag
        self.kjor("2027-01-05", [bolig("1"), sandnes], days={"stavanger": ["2027-01-05"]})
        self.assertNotIn("sandnes", self.tilstand()["start"])
        self.kjor("2027-01-06", [bolig("1"), sandnes, bolig("3", kom="sandnes", first="2027-01-06")])
        self.assertEqual(FalskSMTP.sendt, [])
        self.kjor("2027-01-07", [bolig("1"), sandnes, bolig("4", kom="sandnes", first="2027-01-07")])
        self.assertIn("Nye boliger (1)", self.html())

    def test_gammel_bolig_som_kommer_inn_i_filteret_er_ikke_ny(self):
        self.kjor("2027-01-01", [bolig("1", bed=None)])
        self.kjor("2027-01-02", [bolig("1", bed=2)])
        self.assertEqual(FalskSMTP.sendt, [])

    def test_feilet_sending_flytter_ikke_tilstanden(self):
        self.kjor("2027-01-01", [bolig("1")])
        foer = self.tilstand()
        to = [bolig("1"), bolig("2", first="2027-01-02")]
        FalskSMTP.feil = True
        self.assertEqual(self.kjor("2027-01-02", to), 1)
        self.assertEqual(self.tilstand(), foer)
        self.assertNotIn("example.com", self.utskrift)
        FalskSMTP.feil = False
        self.kjor("2027-01-02", to)
        self.assertIn("Testveien 2", self.html())

    def test_filter(self):
        ok = [bolig("a", sqm=50, bed=1), bolig("b", sqm=120, bed=2, type="Enebolig")]
        ikke = [bolig("c", sqm=49), bolig("d", bed=3), bolig("e", bed=0), bolig("f", bed=None), bolig("g", sqm=None)]
        self.assertTrue(all(map(mail.i_filter, ok)))
        self.assertFalse(any(map(mail.i_filter, ikke)))

    def test_prisnedsettelse(self):
        self.kjor("2027-01-01", [bolig("1"), bolig("2"), bolig("3", bed=4)])
        etter = [bolig("1", price=2_850_000), bolig("2", price=3_100_000), bolig("3", bed=4, price=1_000_000)]
        self.kjor("2027-01-02", etter)
        h = self.html()
        self.assertIn("Satt ned i pris (1)", h)
        self.assertIn("3\u00a0000\u00a0000 kr → 2\u00a0850\u00a0000 kr (−5,0 %)", h)
        self.kjor("2027-01-03", etter)
        self.assertEqual(FalskSMTP.sendt, [])

    def test_maks_15(self):
        self.kjor("2027-01-01", [bolig("x")])
        self.kjor("2027-01-02", [bolig(str(i), first="2027-01-02") for i in range(20)])
        h = self.html()
        self.assertEqual(h.count("finnkode="), 15)
        self.assertIn("og 5 til", h)
        self.assertEqual(len(self.tilstand()["homes"]), 21)

    def test_escaping(self):
        self.kjor("2027-01-01", [bolig("1")])
        self.kjor("2027-01-02", [bolig("2", first="2027-01-02", addr="<script>x</script>", sub='"><img>',
                                       type="A&B", url='javascript:alert("x")')])
        h = self.html()
        for farlig in ("<script>", "<img>", "javascript:", "A&B"):
            self.assertNotIn(farlig, h)
        self.assertIn("&lt;script&gt;", h)

    def test_mangler_hemmeligheter(self):
        del os.environ["ALERT_TO"]
        self.assertEqual(self.kjor("2027-01-01", [bolig("1")]), 0)
        self.assertIn("ikke satt opp", self.utskrift)
        self.assertFalse((self.rot / "state/mail.json").exists())

    def test_feil_meldes_en_gang_og_saa_at_det_er_i_orden(self):
        b = [bolig("1")]
        self.kjor("2027-01-01", b)
        self.kjor("2027-01-02", b, "--nytt-forsok-senere", stale=True)
        self.assertEqual(FalskSMTP.sendt, [])
        self.kjor("2027-01-02", b, stale=True)
        self.assertIn("feilet", self.html())
        self.kjor("2027-01-03", b, stale=True)
        self.assertEqual(FalskSMTP.sendt, [])
        self.kjor("2027-01-04", b)
        self.assertIn("virker igjen", self.html())
        self.kjor("2027-01-05", b)
        self.assertEqual(FalskSMTP.sendt, [])

    def test_venter_bare_naar_en_kommune_mangler(self):
        d = "2027-01-02"
        self.assertTrue(mail.alle_kommuner_hentet({"lastOk": d, "failed": []}, d))
        self.assertTrue(mail.alle_kommuner_hentet({"lastOk": d, "stale": True, "failed": [{"kom": "*"}]}, d))
        self.assertFalse(mail.alle_kommuner_hentet({"lastOk": d, "failed": [{"kom": "sola"}]}, d))
        self.assertFalse(mail.alle_kommuner_hentet({"lastOk": "2027-01-01", "failed": []}, d))
        self.assertFalse(mail.alle_kommuner_hentet({"failed": True}, d))

    def test_feilmelding_navngir_kommunen(self):
        innhold, _ = mail.finn_endringer([], [], {"stale": True, "failed": [{"kom": "sola", "name": "Sola"}]},
                                         {}, {}, [], b"", "2027-01-02")
        self.assertIn("feilet for: Sola.", mail.lag_html(innhold))

    def test_lagrede(self):
        os.environ["LAGREDE"] = '{"ids": ["123456789", 987654321, "555555555"]}'
        a, b = bolig("123456789", bed=5), bolig("987654321")
        self.kjor("2027-01-01", [a, b])
        self.assertEqual(FalskSMTP.sendt, [])
        b2 = bolig("987654321", price=2_700_000, prices=[["2027-01-01", 3_000_000], ["2027-01-02", 2_700_000]])
        solgt = {**a, "status": "solgt", "soldDate": "2027-01-02", "lastPrice": 3_000_000, "sale": None}
        self.kjor("2027-01-02", [b2], sold=[solgt])
        h = self.html()
        self.assertIn("Lagrede boliger (2)", h)
        self.assertIn("Solgt 2.1.2027. Siste prisantydning 3\u00a0000\u00a0000 kr. Salgsprisen er ikke kjent", h)
        self.assertIn("Ny pris. Prisantydning 3\u00a0000\u00a0000 kr → 2\u00a0700\u00a0000 kr (−10,0 %)", h)
        self.assertNotIn("Satt ned i pris", h)
        # Grenen «data» er offentlig: id-en til en lagret bolig utenfor filteret skal ikke kunne leses
        self.assertNotIn("123456789", json.dumps(self.tilstand()))
        self.kjor("2027-01-03", [b2], sold=[solgt])
        self.assertEqual(FalskSMTP.sendt, [])
        self.kjor("2027-01-04", [b2], sold=[{**solgt, "sale": {"price": 3_200_000}}])
        self.assertIn("Salgspris 3\u00a0200\u00a0000 kr", self.html())

    def test_lagrede_med_feil_format(self):
        os.environ["LAGREDE"] = "tull"
        self.assertEqual(self.kjor("2027-01-01", [bolig("1")]), 0)
        self.assertNotIn("tull", self.utskrift)

    def test_ingen_lekkasje_i_loggen(self):
        os.environ["LAGREDE"] = '["1"]'
        self.kjor("2027-01-01", [bolig("1")])
        self.kjor("2027-01-02", [bolig("1", price=1), bolig("424242", first="2027-01-02")])
        self.kjor("2027-01-02", [bolig("1")], "--test")
        for hemmelig in ("example.com", "hemmelig", "Testveien", "424242", "Storhaug", "agrede"):
            self.assertNotIn(hemmelig, self.utskrift)

    def test_test_epost_endrer_ikke_tilstand(self):
        self.assertEqual(self.kjor("2027-01-01", [bolig("1")], "--test"), 0)
        self.assertTrue(FalskSMTP.sendt[0]["Subject"].startswith("[TEST]"))
        self.assertFalse((self.rot / "state/mail.json").exists())

    def test_dry_run(self):
        self.kjor("2027-01-01", [bolig("1")])
        foer = self.tilstand()
        for k in HEM:
            del os.environ[k]
        fil = self.rot / "ut.html"
        self.kjor("2027-01-02", [bolig("2", first="2027-01-02")], "--dry-run", str(fil))
        self.assertIn("Testveien 2", fil.read_text(encoding="utf-8"))
        self.assertEqual(FalskSMTP.sendt, [])
        self.assertEqual(self.tilstand(), foer)

    def test_odelagt_tilstand_overskrives_ikke(self):
        fil = self.rot / "state/mail.json"
        fil.write_text("{", encoding="utf-8")
        self.assertEqual(self.kjor("2027-01-01", [bolig("1")]), 1)
        self.assertEqual(fil.read_text(encoding="utf-8"), "{")

    def test_jobb_feilet(self):
        self.assertEqual(self.kjor("2027-01-01", [], "--jobb-feilet", "https://github.com/x/y/actions/runs/1"), 0)
        self.assertIn("actions/runs/1", self.html())


if __name__ == "__main__":
    unittest.main()
