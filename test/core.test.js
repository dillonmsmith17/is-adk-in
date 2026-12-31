// Shared-code lock, config sanity, day rollover, lift hours, road segments, and the pages themselves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { digest } from "../scripts/sync.js";
import { resolveLifts } from "../src/sources/lifts.js";
import { parseHomewood } from "../src/sources/resorts-tahoe.js";
import { evaluate, closureBlocks } from "../src/engine.js";
import { assemble, logDay, localNow, bannerFor } from "../src/build.js";
import { report } from "../src/report.js";
import * as R from "../site/render.js";
import * as F from "./fixture.js";

const root = new URL("../", import.meta.url), json = p => JSON.parse(readFileSync(new URL(p, root)));
const cfg = json("config/locations.json"), site = json("config/region.json");
const T = json("test/regions/is-tahoe-in/locations.json").locations, tl = id => T.find(l => l.id === id);

test("shared code matches core.lock (edit, then npm run sync)", async () => assert.equal(await digest(root), readFileSync(new URL("core.lock", root), "utf8").trim()));

test("config: unique ids, known regions, sane numbers, alert zones", () => {
  const ids = cfg.locations.map(l => l.id), regs = new Set(cfg.regions.map(r => r.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const l of cfg.locations) { assert.match(l.id, /^[a-z0-9-]+$/); assert.ok(regs.has(l.region), l.id); assert.ok(l.top > (l.base ?? l.trailhead ?? 0), l.id); assert.ok(l.zones?.length === 2 && /Z\d/.test(l.zones[0]), `${l.id} zones`); if (l.kind === "resort") assert.ok(l.operator && l.base, l.id); for (const r of Object.keys(l.roadSpan || {})) assert.ok(l.routes.includes(r), l.id); }
});

/* Lift boards read "closed" all night. That must never turn a powder day into a NO. */
const closed = { liftsOpen: 0, liftsTotal: 8, lifts: { A: "closed" }, source: "t" }, open = { liftsOpen: 6, liftsTotal: 8, terrainPct: 60, source: "t" };
test("4 am: a closed board uses yesterday's reading and says so", () => {
  const { status } = resolveLifts(closed, { ran: { date: "2026-12-30", status: open }, day: { date: "2026-12-30", status: open } }, { date: "2026-12-31", hour: 4.2 });
  assert.deepEqual([status.liftsOpen, status.unconfirmed], [6, "yesterday"]);
  const l = tl("northstar"), r = evaluate(l, F.wx(l), { today: 6, lifts: status, station: { depth: 40, elev: null, date: "x" } });
  assert.ok(!r.trace.some(t => t.s === "bad" && /lift|open/i.test(t.t))); assert.ok(r.flags.some(f => f.kind === "lifts"));
});
test("4 am with no history is 'too early to call', not 'not open'", () => {
  const { status } = resolveLifts(closed, {}, { date: "2026-12-31", hour: 4 }); assert.equal(status.pending, true);
  const l = tl("northstar"); assert.equal(evaluate(l, F.wx(l), { today: 6, lifts: status }).why, "Too early to call");
});
test("a board that's still closed at 10:30 is believed, and tomorrow uses the last day it ran", () => {
  const { status, memo } = resolveLifts(closed, { ran: { date: "2026-12-30", status: open } }, { date: "2026-12-31", hour: 10.5 });
  assert.equal(status.liftsOpen, 0); assert.equal(status.next.liftsOpen, 6); assert.equal(memo.day.status.liftsOpen, 0);
});
test("at 9:20 with nothing turning yet, wait", () => assert.ok(resolveLifts(closed, { ran: { date: "2026-12-30", status: open } }, { date: "2026-12-31", hour: 9.3 }).status.unconfirmed));
test("evening keeps the day's reading; scheduled lifts count as scheduled", () => {
  assert.equal(resolveLifts(closed, { day: { date: "2026-12-31", status: open }, ran: { date: "2026-12-31", status: open } }, { date: "2026-12-31", hour: 19 }).status.unconfirmed, "earlier today");
  const s = resolveLifts({ ...closed, lifts: { A: "scheduled", B: "scheduled", C: "closed" } }, {}, { date: "2026-12-31", hour: 6 }).status; assert.deepEqual([s.liftsOpen, s.unconfirmed], [2, "scheduled"]);
});
test("a failed read uses a recent one; a hill that isn't open for the season stays a no", () => {
  assert.equal(resolveLifts({ errors: ["x"] }, { ran: { date: "2026-12-30", status: open }, day: { date: "2026-12-30", status: open } }, { date: "2026-12-31", hour: 11 }).status.reason, "error");
  assert.ok(resolveLifts({ errors: ["x"] }, {}, { date: "2026-12-31", hour: 11 }).status.errors);
  assert.equal(resolveLifts({ ...closed, notOpenYet: true }, {}, { date: "2026-12-31", hour: 4 }).status.pending, undefined);
});

/* The Dec 31, 2026 Emerald Bay closure. */
const eb = { status: "CLOSED", where: "Eagle Point Campground", spans: [{ from: "Eagle Point Campground", to: "Rubicon Point", lat: [38.951, 38.975], lon: [-120.1, -120.084] }] };
test("a closure only blocks spots whose approach uses that stretch", () => {
  for (const id of ["palisades-olympic", "palisades-alpine", "homewood", "silver-peak", "ellis-peak", "tallac", "luther"]) assert.equal(closureBlocks(tl(id), "SR-89", eb), false, id);
  assert.equal(closureBlocks(tl("jakes"), "SR-89", eb), true);
  const l = tl("homewood"), r = evaluate(l, F.wx(l), { today: 6, roads: { 89: eb, 80: { status: "R0" } }, lifts: open }); assert.notEqual(r.why, "SR-89 closed"); assert.ok(r.trace.some(t => /not on the way/.test(t.t)));
});
test("Homewood's December 2026 page layout", () => {
  const s = parseHomewood(gunzipSync(readFileSync(new URL("fixtures/homewood-2026-12.html.gz", import.meta.url))).toString("utf8"));
  assert.deepEqual([s.liftsTotal, s.liftsOpen, s.trailsOpen, s.reportedBase], [7, 0, 0, 14]); assert.ok(s.trailsTotal >= 60);
});

/* Pages */
const wx = Object.fromEntries(cfg.locations.map(l => [l.id, F.wx(l)])), day0 = Object.values(wx)[0].core.days[6].date;
const data = assemble({ site, regions: cfg.regions, locations: cfg.locations, weather: wx, lifts: cfg.locations.map(l => l.kind === "resort" ? open : null), rules: site.rules, now: new Date(`${day0}T20:00:00Z`) });
const at = (n, h) => new Date(Date.parse(`${day0}T00:00:00Z`) + (n * 24 + h) * 36e5);
test("after midnight, yesterday's 'tomorrow' becomes today; after three days the page says it's stale", () => {
  assert.deepEqual(R.dayIndex(data, at(0, 20)), { i: 0, stale: false }); assert.deepEqual(R.dayIndex(data, at(1, 14)), { i: 1, stale: false }); assert.equal(R.dayIndex(data, at(4, 14)).stale, true);
  const html = R.home(data, { now: at(1, 14) }); assert.match(html, /From last night's forecast/); assert.match(R.home(data, { now: at(4, 14) }), /out of date/);
  // still "today" late in the evening local time, when UTC has already rolled over
  assert.equal(R.dayIndex(data, at(1, 3)).i, 0);
});
test("front page has a tile for every spot, and filters narrow it", () => {
  const c = h => (h.match(/class="tile /g) || []).length, now = at(0, 20);
  assert.equal(c(R.home(data, { now })), cfg.locations.length); assert.equal(c(R.home(data, { now, kind: "tour" })), cfg.locations.filter(l => R.cat(l) === "tour").length);
  assert.equal(c(R.home(data, { now, only: true })), data.locations.filter(l => l.days[0].yes).length); assert.equal((R.home(data, { now }).match(/<h1/g) || []).length, 1);
});
test("every page renders on every day with no holes in it", () => {
  for (const l of data.locations) for (const n of [0, 1, 2]) { const h = R.spot(data, l, { now: at(n, 20), root: "" }); assert.ok(!/undefined|NaN|\[object|null″/.test(h), `${l.id} day ${n}: ${(h.match(/.{40}(undefined|NaN|\[object|null″).{20}/) || [])[0]}`); assert.equal((h.match(/<h1/g) || []).length, 1); }
  assert.ok(!/undefined|NaN/.test(R.how(data, { now: at(0, 20), root: "" })));
});
test("page text is escaped", () => { const d = structuredClone(data); d.locations[0].name = "<script>x</script>"; assert.ok(!R.home(d, { now: at(0, 20) }).includes("<script>")); });
test("season log records daytime runs only", () => {
  const L = [{ id: "a", days: [{ yes: true }] }]; assert.deepEqual(logDay({}, L, { date: "2027-01-01", hour: 3 }), {}); assert.deepEqual(logDay({}, L, { date: "2027-01-01", hour: 12 }), { a: { "2027-01-01": 1 } });
});
test("local time and the hazard banner", () => {
  assert.equal(localNow("America/Los_Angeles", new Date("2027-01-01T03:30:00Z")).date, "2026-12-31");
  const b = bannerFor({ avy: { rated: true, atl: 5, ntl: 5, btl: 5, link: "x" }, locations: [], today: day0 }); assert.match(b[0].text, /Extreme/); assert.equal(bannerFor({ avy: { rated: true, atl: 2, ntl: 2, btl: 1 }, locations: [] }).length, 0);
});
test("a storm closure today doesn't make the weekend a NO, and Extreme today doesn't become a Saturday YES", () => {
  const l = tl("sierra"), r = evaluate(l, F.wx(l), { today: 6, lifts: { ...closed }, station: { depth: 60, elev: null, date: "x" } });
  assert.equal(r.days[0].why, "Lifts not spinning"); assert.ok(!r.days[1].trace.some(t => t.s === "bad" && /open|lift/i.test(t.t))); assert.ok(r.days[1].flags.some(f => /reopen/.test(f.text)));
  const t = tl("castle-peak"), w = structuredClone(F.wx(t)); w.top.days[6].snow = 20;
  const q = evaluate(t, w, { today: 6, avy: { atl: 5, ntl: 5, btl: 5, tomorrow: { atl: 3, ntl: 3, btl: 3 } }, station: { depth: 60, elev: null, date: "x" } });
  assert.equal(q.days[0].yes, false); assert.equal(q.days[2].yes, false); assert.ok(q.days[2].trace.some(x => /red flag/.test(x.t)));
});
test("on a tour, avalanche danger is the headline reason even under a blizzard warning and a closed road", () => {
  const t = tl("castle-peak"), w = F.wx(t), day = w.core.days[6].date, alerts = [{ event: "Blizzard Warning", kind: "stop", from: `${day}T00:00:00Z`, to: `${day}T23:59:00Z`, zones: t.zones, headline: "b" }];
  const r = evaluate(t, w, { today: 6, alerts, roads: { 80: { status: "CLOSED" } }, avy: { atl: 5, ntl: 5, btl: 5 }, station: { depth: 60, elev: null, date: "x" } });
  assert.equal(r.why, "Extreme avy danger"); assert.match(r.qual, /out from under it/); assert.ok(r.flags.some(f => f.text === "Extreme avy danger")); assert.match(report(t, r.days[0]), /danger is Extreme/);
});

/* The map's roads. */
test("map: roads and shields draw, and are credited", () => {
  const map = json("config/map.json"), h = R.mapView({ ...data, map }, data.locations, 0, "", null);
  assert.ok(map.roads.length >= 8); assert.equal((h.match(/class="road/g) || []).length, map.roads.length); assert.ok((h.match(/class="sh/g) || []).length >= map.roads.length * .8 + 1); assert.match(h, /OpenStreetMap contributors/); assert.ok(!/NaN|undefined/.test(h));
  for (const r of map.roads) for (const g of r.lines) for (const [x, y] of g) assert.ok(x > map.box[0] - .1 && x < map.box[2] + .1 && y > map.box[1] - .1 && y < map.box[3] + .1, r.ref);
});
test("map: a closure follows the road between its ends, and one off the map isn't drawn", () => {
  const bend = [[[-120.12, 39.0], [-120.085, 38.975], [-120.11, 38.96], [-120.1, 38.951], [-120.0, 38.93]]], s = R.closedStretch(bend, eb.spans[0]);
  assert.ok(s.some(p => p[0] < -120.105), "includes the bend outside the box"); assert.ok(!s.some(p => p[0] > -120.09 && p[1] < 38.95)); assert.equal(R.closedStretch(bend, { lat: [38.55, 38.56], lon: [-120.28, -120.26] }), null);
});
