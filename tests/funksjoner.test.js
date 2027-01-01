import test from "node:test";
import assert from "node:assert/strict";
import { agree, bargaining, best, daysOut, forBudget, issue, latestIssue, monthlyLog, oslo, seasons, street, streetLog, toIcs, viewingPlan, weekStart } from "../src/lib/more.js";

const h = (o = {}) => ({ id: "1", kom: "stavanger", sub: "Hinna", addr: "Gata 1, Stavanger", type: "Leilighet", grp: "leil", sqm: 60, bed: 2, year: 2000, total: 4e6, price: 4e6, pub: "2026-12-01", prices: [["2026-12-01", 4e6]], level: { lvl: null }, ...o });
const sold = (n, days, o = {}) => Array.from({ length: n }, (_, i) => h({ id: `s${i}`, status: "solgt", soldDate: "2026-12-20", days, ...o }));

test("visninger vises i norsk tid, sommer og vinter", () => {
  assert.deepEqual(oslo("2027-01-03T12:00:00.000Z"), { day: "2027-01-03", time: "13:00" });
  assert.deepEqual(oslo("2027-07-03T22:30:00.000Z"), { day: "2027-07-04", time: "00:30" });
});
test("visningsplan: uker, rekkefølge og kollisjoner", () => {
  const now = Date.parse("2027-01-01T00:00:00Z");
  const p = viewingPlan([h({ viewings: ["2027-01-04T15:00:00Z", "2026-12-30T15:00:00Z"] }), h({ id: "2", viewings: ["2027-01-04T15:44:00Z"] }), h({ id: "3", viewings: ["2027-01-03T12:00:00Z", "2027-01-04T16:29:00Z"] })], now);
  assert.deepEqual(p.list.map(v => v.h.id), ["3", "1", "2", "3"]);
  assert.deepEqual(p.weeks.map(w => w.week), ["2026-12-28", "2027-01-04"]);
  assert.deepEqual(p.list.map(v => v.clash.map(x => x.id)), [[], ["2"], ["1"], []]);
  assert.equal(weekStart("2027-01-03"), "2026-12-28");
});
test("kalenderfil: riktig tid, skjermede tegn og korte linjer", () => {
  const s = toIcs([{ h: h({ addr: "Øvre, gate; 1 " + "å".repeat(80) }), t: Date.parse("2027-01-04T15:00:00Z") }], () => "https://x.no", 0);
  assert.match(s, /DTSTART:20270104T150000Z\r\nDTEND:20270104T154500Z/);
  assert.match(s, /Øvre\\, gate\\; 1/);
  for (const l of s.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75);
});
test("beste verdi markeres bare når det er forskjell", () => {
  assert.equal(best([3, null, 1], -1), 1);
  assert.equal(best([3, 5], 1), 5);
  assert.equal(best([3, 3], 1), null);
  assert.equal(best([3, null], 1), null);
  assert.equal(best([3, 5], 0), null);
});
test("forhandlingsrom", () => {
  const today = "2027-01-01";
  assert.equal(bargaining(h({ new: true }), [], today), null);
  assert.equal(bargaining(h({ pub: "2026-12-28" }), sold(6, 20), today).room, "lite");
  const long = bargaining(h({ pub: "2026-08-01", prices: [["a", 42e5], ["b", 4e6]] }), sold(6, 20), today);
  assert.equal(long.room, "godt");
  assert.equal(long.pace.where, "Hinna");
  assert.equal(bargaining(h(), sold(4, 20), today).pace, null);
  assert.equal(bargaining(h(), sold(6, 20, { kom: "sandnes" }), today).pace, null);
  assert.equal(daysOut(h({ relist: { pub: "2026-10-01" } }), today), 92);
});
test("gatehistorikk skiller gate og bygg", () => {
  assert.deepEqual(street({ addr: "Breivikveien 33 D, Stavanger" }), { street: "breivikveien", no: 33 });
  assert.deepEqual(street({ addr: "Consul Sigval Bergesens vei 108, Stavanger" }), { street: "consul sigval bergesens vei", no: 108 });
  assert.equal(street({ addr: "Stavanger" }), null);
  const r = streetLog(h(), [h(), h({ id: "2", addr: "Gata 12" }), h({ id: "3", addr: "Gata 1B" }), h({ id: "4", addr: "Gata 1", kom: "sola" }), h({ id: "5", addr: "Storgata 1" })]);
  assert.deepEqual(r.map(x => [x.h.id, x.building]), [["3", true], ["2", false]]);
});
test("sesong krever minst åtte år", () => {
  const ix = []; let v = 100;
  for (let y = 2000; y < 2010; y++) for (const [k, g] of [["K1", 1.03], ["K2", 1.02], ["K3", 1], ["K4", 0.99]]) { v *= g; ix.push([`${y}${k}`, v]); }
  assert.deepEqual(seasons(ix).map(s => [s.k, Math.round(s.med * 100)]), [["K1", 3], ["K2", 2], ["K3", 0], ["K4", -1]]);
  assert.deepEqual(seasons(ix.slice(0, 12)), []);
});
test("måneder med for lite data utelates", () => {
  const dates = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 9, 12 + i)).toISOString().slice(0, 10));
  const r = monthlyLog({ dates, series: { "stavanger|*|*": { n: dates.map((_, i) => (i > 20 ? null : 100)), cuts: dates.map(() => 1) } } }, ["stavanger"], "");
  assert.deepEqual(r.map(x => [x.month, x.n, Math.round(x.cutRate * 100)]), [["2026-10", 100, 30]]);
});
test("budsjett: 85–100 % av beløpet og minst tre boliger", () => {
  const l = [h(), h({ id: "2", sqm: 70 }), h({ id: "3", sqm: 80, total: 34e5 }), h({ id: "4", total: 33e5 }), h({ id: "5", total: 41e5 }), h({ id: "6", new: true })];
  const r = forBudget(l, [], 4e6, "leil", "2027-01-01");
  assert.deepEqual([r.length, r[0].n, r[0].sqm], [1, 3, 70]);
  assert.equal(forBudget(l.slice(0, 2), [], 4e6, "", "2027-01-01").length, 0);
});
test("ukens utgave dekker søndag til lørdag", () => {
  assert.equal(latestIssue("2027-01-01"), "2026-12-27");
  assert.equal(latestIssue("2027-01-03"), "2027-01-03");
  const e = issue("2026-12-27", [h({ pub: "2026-12-20" }), h({ id: "2", pub: "2026-12-27" }), h({ id: "3", pub: "2026-11-01", prices: [["2026-11-01", 4e6], ["2026-12-26", 38e5]] })], sold(5, 9, { pub: "2026-12-11" }), { dates: [], series: {} });
  assert.deepEqual([e.from, e.to, e.fresh.length, e.cuts.length, e.sold.length, e.days, e.covered], ["2026-12-20", "2026-12-26", 1, 1, 5, 9, 0]);
});
test("ukens utgave vet når salgene ikke er sjekket", () => {
  const t = sold => ({ dates: ["2026-12-21"], series: { "stavanger|*|*": { n: [5], sold: [sold] } } });
  assert.equal(issue("2026-12-27", [], [], t(null)).soldKnown, false);
  assert.equal(issue("2026-12-27", [], [], t(0)).soldKnown, true);
});
test("felles liste: enige, uenige og venter", () => {
  const g = agree({ a: "ja", b: "ja", c: "nei", d: "kanskje", f: "nei" }, { a: "kanskje", b: "nei", c: "nei", g: "ja", d: "ja" }, ["e"], []);
  assert.deepEqual([g.enige.sort(), g.uenige, g.venter.sort(), g.nei.sort()], [["a", "d"], ["b"], ["e", "g"], ["c", "f"]]);
});
