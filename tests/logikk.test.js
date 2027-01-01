import test from "node:test";
import assert from "node:assert/strict";
import { applyFilters, inMode, lastCut, median, parseSale, saleOf, weekly } from "../src/lib/logic.js";
import { NO_FILTER, START_FILTER } from "../src/lib/store.js";

const h = (o = {}) => ({ id: "1", kom: "sandnes", sub: "Lura", addr: "Testveien 1", grp: "leil", bed: 2, sqm: 60, total: 3e6, pub: "2027-01-01", prices: [], level: { lvl: "normal", diff: 0 }, ...o });
const ids = (list, f) => applyFilters(list, f, "2027-01-02").map(x => x.id);

test("startfilteret tar 1–2 soverom og minst 50 m²", () => {
  const l = [h(), h({ id: "2", bed: 3 }), h({ id: "3", sqm: 49 }), h({ id: "4", bed: 1, sqm: 50 }), h({ id: "5", bed: null })];
  assert.deepEqual(ids(l, START_FILTER), ["1", "4"]);
  assert.equal(ids(l, NO_FILTER).length, 5);
});
test("3 soverom betyr 3 eller flere", () => assert.deepEqual(ids([h({ bed: 5 }), h({ id: "2" })], { ...NO_FILTER, bed: [3] }), ["1"]));
test("boliger uten prisnivå sorteres sist", () => {
  const l = [h({ level: { lvl: null, diff: -0.5 } }), h({ id: "2", level: { lvl: "billig", diff: -0.1 } }), h({ id: "3", level: null })];
  assert.equal(ids(l, NO_FILTER)[0], "2");
});
test("siste priskutt", () => {
  assert.equal(lastCut({ prices: [["a", 100], ["b", 110]] }), null);
  assert.equal(lastCut({ prices: [["a", 100], ["b", 90], ["c", 95]] }).date, "b");
});
test("salgspris leses og kontrolleres", () => {
  assert.equal(parseSale("4 150 000 kr", 4e6).price, 4150000);
  assert.equal(parseSale("4.150.000", 4e6).price, 4150000);
  assert.equal(parseSale("4,15 mill.", 4e6).price, 4150000);
  assert.ok(parseSale("41500000", 4e6).warn);
  assert.ok(parseSale("abc", 4e6).error);
  assert.ok(parseSale("", 4e6).error);
});
test("egen salgspris går foran", () => {
  const s = saleOf({ id: "1", lastPrice: 4e6, sale: { price: 4e6 } }, { 1: { price: 4.4e6 } });
  assert.equal(Math.round(s.over * 100), 10);
  assert.equal(saleOf({ id: "2", lastPrice: 1 }, {}), null);
});
test("uker uten data er hull", () => {
  const w = weekly(["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-09"], [1, null, null, 2]);
  assert.deepEqual(w.map(x => x.value), [1, null, 2]);
});
test("standard og median", () => {
  assert.ok(inMode(h({ reno: "lett" }), "oppussing"));
  assert.ok(!inMode(h({ reno: "lett", modern: ["nytt bad"] }), "klar"));
  assert.equal(median([3, 1, 2, null]), 2);
});
