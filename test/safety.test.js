// Measured snow, DEC's avalanche center, the red-flag check and NWS alerts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as S from "../src/sources/snow.js";
import { parseForecast, inZone } from "../src/sources/avalanche.js";
import { parseAlerts, alertsFor } from "../src/sources/alerts.js";
import { evaluate } from "../src/engine.js";
import * as F from "./fixture.js";

const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const { locations } = json("./regions/is-adk-in/locations.json"), { rules } = json("./regions/is-adk-in/region.json");
const loc = id => locations.find(l => l.id === id), now = new Date("2026-12-31T19:00:00Z");

const P = (p, z, w, t) => parseForecast(p, z, w, t, "NYSAC");
// --- calm weather with a solid base, so only the thing under test decides
const calm = l => { const w = structuredClone(F.wx(l)); for (const p of [w.core, w.top]) { for (const d of p.days) Object.assign(d, { snow: 0, rain: 0, hi: 25, lo: 12, gust: 15 }); for (const k of ["snow", "rain", "precip"]) p.hours[k] = p.hours[k].map(() => 0); p.hours.gust = p.hours.gust.map(() => 15); p.hours.temp = p.hours.temp.map(() => 20); } w.core.days[4].snow = w.top.days[4].snow = 3; return w; };
const quiet = d => ({ date: d, avalanche: { level: null }, advisory: null, items: ["x"] });
const run = (id, o = {}, edit = () => {}) => { const l = loc(id), w = calm(l); edit(w); return evaluate(l, w, { today: 6, rules, dec: quiet(w.core.days[6].date), station: { grid: true, depth: 30, date: w.core.days[6].date, label: "grid", rise2: 0, rise3: 0 }, ...o }); };

test("observer correction: held-out observers land closer than the raw grid, without the low bias", () => {
  const obs = json("./fixtures/observers.json"), deep = obs.filter(o => o.depth >= 4), avg = a => a.reduce((s, x) => s + x, 0) / a.length;
  const raw = deep.map(o => o.grid - o.depth), fix = deep.map(o => o.grid * S.correction(o, obs) - o.depth);
  assert.ok(deep.length > 50);
  assert.ok(avg(fix.map(Math.abs)) < 0.75 * avg(raw.map(Math.abs)), `raw ${avg(raw.map(Math.abs))} fixed ${avg(fix.map(Math.abs))}`);
  assert.ok(Math.abs(avg(fix)) < 1 && Math.abs(avg(raw)) > 2);
});
test("spot depths use the newest grid within two days, and nothing older", () => {
  const g = new Int16Array(372 * 372).fill(254), l = [loc("marcy-dam")], o = [{ id: "a", name: "A", lat: 44.16, lon: -73.95, date: "2026-12-31", depth: 14 }];
  const r = S.spotDepths(l, { "2026-12-30": g, "2026-12-31": g }, o, "2026-12-31");
  assert.equal(r.date, "2026-12-31"); assert.equal(r.spots["marcy-dam"].raw, 10); assert.ok(r.spots["marcy-dam"].depth > 12.5 && r.spots["marcy-dam"].depth <= 14); assert.equal(r.spots["marcy-dam"].near[0].depth, 14);
  assert.equal(S.spotDepths(l, { "2026-12-27": g }, o, "2026-12-31"), null);
});
test("a clean day in avalanche terrain can be a YES", () => { const r = run("bennies"); assert.equal(r.yes, true, r.why); });
test("red flags stop avalanche terrain but not a sheltered trail", () => {
  const storm = { station: { grid: true, depth: 30, date: calm(loc("bennies")).core.days[6].date, label: "g", rise2: 14, rise3: 20 } };
  const r = run("bennies", storm); assert.equal(r.yes, false); assert.equal(r.why, "Avalanche red flag"); assert.equal(r.tomorrow.yes, false);
  assert.equal(run("marcy-dam", storm).yes, true);
  assert.match(run("gothics", {}, w => { w.top.days[6].rain = 0.4; }).trace.find(t => /red flag/.test(t.t)).t, /Rain/);
  assert.match(run("bennies", {}, w => { w.top.days[5].snow = 7; w.top.days[5].gust = 55; }).trace.find(t => /red flag/.test(t.t)).t, /55 mph/);
});
const fc = (u, m, l, over = {}) => ({ product_type: "forecast", published_time: "2026-12-31T12:00:00Z", expires_time: "2027-01-01T12:00:00Z", bottom_line: "<p>Careful.</p>", danger: [{ valid_day: "current", upper: u, middle: m, lower: l }, { valid_day: "tomorrow", upper: 2, middle: 1, lower: 1 }], ...over });
test("DEC's avalanche center: only a live, rated forecast counts", () => {
  assert.equal(P(json("./fixtures/decaf.json"), null, null, now).rated, false);
  const a = P(fc(3, 3, 1), null, null, now); assert.deepEqual([a.rated, a.atl, a.btl, a.tomorrow.atl], [true, 3, 1, 2]);
  // just expired: yesterday's outlook for today stands in, labeled; a day later nothing does
  const gap = P(fc(5, 5, 5), null, null, new Date("2027-01-01T13:00:00Z")); assert.deepEqual([gap.rated, gap.atl, gap.outlook], [true, 2, true]);
  assert.equal(P(fc(3, 3, 1), null, null, new Date("2027-01-03")).rated, false);
  assert.equal(P(fc(2, 2, 1), null, { published_time: "2026-12-31T12:00:00Z", expires_time: "2027-01-01T12:00:00Z" }, now).atl, 4);
});
test("a current rating outranks the weekly notice and the weather check, both ways", () => {
  const weekly = { ...quiet(calm(loc("bennies")).core.days[6].date), avalanche: { level: 3, text: "Considerable Avalanche Danger" } };
  assert.equal(run("bennies", { dec: weekly }).yes, true);
  assert.equal(run("bennies", { dec: { ...weekly, avalanche: { level: 4, text: "High Avalanche Danger" } } }).yes, false);
  assert.equal(run("bennies", { dec: weekly, avy: P(fc(1, 1, 1), null, null, now) }).yes, true);
  const r = run("bennies", { avy: P(fc(3, 3, 3), null, null, now) }); assert.equal(r.yes, true); assert.match(r.qual, /under 30°, or do a snow test/); assert.ok(r.flags.some(f => /Considerable/.test(f.text)));
  assert.equal(run("bennies", { avy: P(fc(4, 4, 3), null, null, now) }).yes, false);
});
test("the forecast zone covers the High Peaks and not the Catskills", () => {
  const poly = [[[-74.4, 43.95], [-73.5, 43.95], [-73.5, 44.5], [-74.4, 44.5]]];
  assert.ok(inZone(loc("gothics"), poly)); assert.ok(!inZone(loc("spruceton"), poly));
});
test("NWS alerts: matched by zone and time; warnings that matter stop tours, floods are ignored", () => {
  const f = (event, from, to, zones) => ({ properties: { event, onset: from, ends: to, geocode: { UGC: zones }, headline: event } });
  const d = calm(loc("gothics")).core.days[6].date, at = h => `${d}T${h}:00:00-05:00`;
  const a = parseAlerts({ features: [f("High Wind Warning", at("06"), at("20"), ["NYZ034"]), f("Flood Warning", at("06"), at("20"), ["NYC031"]), f("Winter Storm Warning", at("18"), at("23"), ["NYZ034"])] });
  assert.equal(a.length, 2); assert.deepEqual(alertsFor(loc("gothics"), a, d).map(x => x.event), ["High Wind Warning"]); assert.equal(alertsFor(loc("hunter"), a, d).length, 0);
  assert.equal(run("jackrabbit", { alerts: a }).yes, false);
});
test("every spot has its alert zones", () => { for (const l of locations) assert.ok(l.zones?.length === 2 && /Z\d/.test(l.zones[0]), l.id); });
test("measured snowpack growth is a floor on new snow", () => {
  const r = run("jackrabbit", { station: { grid: true, depth: 22, date: calm(loc("jackrabbit")).core.days[6].date, label: "g", rise2: 10, rise3: 15 } });
  assert.equal(r.s72, 15); assert.equal(r.measured72, true); assert.equal(r.surface, "Powder"); assert.equal(run("jackrabbit").measured72, false);
  const h = run("hunter", { lifts: { liftsOpen: 6, liftsTotal: 13, reportedBase: 20, source: "t" }, station: { grid: true, depth: 19, date: calm(loc("hunter")).core.days[6].date, label: "g", rise2: 10, rise3: 18 } });
  assert.notEqual(h.surface, "Powder"); assert.equal(h.measured72, false);
});
