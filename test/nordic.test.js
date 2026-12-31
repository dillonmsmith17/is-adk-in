// Nordic is its own category: groomed centers, free trails, and the parsers that read trail reports.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseRoyalGorge, parseDewey, parseVailNordic } from "../src/sources/nordic.js";
import { parseSodaSprings } from "../src/sources/resorts-tahoe.js";
import { resolveLifts } from "../src/sources/lifts.js";
import { evaluate } from "../src/engine.js";
import { assemble } from "../src/build.js";
import * as R from "../site/render.js";
import * as F from "./fixture.js";
const fx = n => gunzipSync(readFileSync(new URL(`./fixtures/${n}.gz`, import.meta.url))).toString(), json = p => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const T = json("./regions/is-tahoe-in/locations.json"), A = json("./regions/is-adk-in/locations.json"), site = json("./regions/is-tahoe-in/region.json"), tl = id => T.locations.find(l => l.id === id);
const NYE = new Date("2026-12-31T20:00:00Z"), deep = { depth: 60, elev: null, date: "x" };

test("Royal Gorge: a dated closure notice beats the trail count, and only on that date", () => {
  const h = fx("royal-gorge.html"), a = parseRoyalGorge(h, NYE);
  assert.deepEqual([a.manualOpen, a.trailsOpen, a.trailsTotal, a.next.manualOpen, a.next.trailsOpen], [false, 0, 81, true, 51]);
  const b = parseRoyalGorge(h, new Date("2027-01-01T20:00:00Z")); assert.deepEqual([b.manualOpen, b.trailsOpen, b.kmGroomed], [true, 51, 24.4]);
  assert.throws(() => parseRoyalGorge(h, new Date("2027-01-05T20:00:00Z")), /is from 2026-12-31/); assert.throws(() => parseRoyalGorge("<html></html>", NYE), /layout/);
});
test("Dewey: reads the crew's dated note, refuses a stale or unclear one", () => {
  const h = fx("dewey.html"), d = parseDewey(h, NYE); assert.equal(d.manualOpen, true); assert.match(d.note, /Groomed and ready to go/);
  assert.throws(() => parseDewey(h, new Date("2027-01-08T20:00:00Z")), /is from/);
  assert.equal(parseDewey("CURRENT TRAIL CONDITIONS As of 12/31/26 All trails are closed until the next storm. ~the crew", NYE).manualOpen, false);
  assert.throws(() => parseDewey("CURRENT TRAIL CONDITIONS As of 12/31/26 Happy new year! ~the crew", NYE), /doesn't say/);
});
test("Kirkwood's trail board is believed by day and ignored overnight", () => {
  const feed = n => [{ GroomingAreas: [{ Name: "Cross Country Center", Trails: [1, 2, 3].map(i => ({ Id: i, Name: `T${i}`, IsOpen: i <= n })) }, { Name: "Front Side", Trails: [{ Id: 9, IsOpen: true }] }] }];
  assert.deepEqual([parseVailNordic(feed(2)).trailsOpen, parseVailNordic(feed(2)).trailsTotal], [2, 3]);
  const s = parseVailNordic(feed(0)), at = hour => resolveLifts(s, {}, { date: "2026-12-31", hour }).status.manualOpen;
  assert.equal(at(4), null); assert.equal(at(12), false); assert.equal(s.next.manualOpen, null); assert.throws(() => parseVailNordic([{ GroomingAreas: [] }]));
});
test("Soda Springs: lifts plus its own base depth, while the report is fresh", () => {
  const p = d => parseSodaSprings(JSON.parse(fx("soda-lifts.json")), JSON.parse(fx("soda-trails.json")), JSON.parse(fx("soda-reports.json")), d);
  assert.equal(p(NYE).reportedBase, 70); assert.ok(p(NYE).liftsTotal >= 2); assert.equal(p(new Date("2027-01-09T00:00:00Z")).reportedBase, null);
});
test("a center with no readable report can be a YES, but it always says to check", () => {
  const l = tl("kirkwood-xc"), r = evaluate(l, F.wx(l), { today: 6, station: deep, lifts: { manualOpen: null, dayLevel: true } });
  assert.equal(r.yes, true); assert.match(r.qual, /Check their grooming report/); assert.ok(r.flags.some(f => f.text === "Check grooming first"));
  assert.equal(evaluate(l, F.wx(l), { today: 6, station: deep, lifts: { manualOpen: false, source: "t" } }).yes, false);
});
test("High danger: flat Nordic trails stay open, trails under slide paths and tours don't", () => {
  const o = { today: 6, station: deep, avy: { atl: 4, ntl: 4, btl: 4 } }, run = id => { const l = tl(id), w = structuredClone(F.wx(l)); return evaluate(l, w, o); };
  assert.ok(!run("paige-meadows").trace.some(t => t.s === "bad" && /Avalanche/.test(t.t))); assert.equal(run("blackwood").yes, false); assert.equal(run("waterhouse").yes, false);
});
test("Nordic gets its own filter and section, and stays out of the overall best bets", () => {
  const weather = Object.fromEntries(T.locations.map(l => [l.id, F.wx(l)])), depths = Object.fromEntries(T.locations.map(l => [l.snotel, deep]));
  const lifts = T.locations.map(l => l.kind === "tour" ? null : l.nordic ? { manualOpen: true, trailsOpen: 9, source: "t" } : { liftsOpen: 6, liftsTotal: 8, terrainPct: 70, source: "t" });
  const D = assemble({ site, ...T, weather, depths, lifts, issues: [], now: NYE }), now = new Date(`${D.locations[0].days[0].date}T20:00:00Z`), N = D.locations.filter(l => l.nordic);
  const count = o => (R.home(D, { now, ...o }).match(/class="tile /g) || []).length;
  assert.equal(count({ kind: "resort" }) + count({ kind: "tour" }) + count({ kind: "nordic" }), D.locations.length); assert.equal(count({ kind: "nordic" }), N.length);
  const h = R.home(D, { now }); assert.match(h, /<h2 id="r-nordic">Nordic<\/h2>/); assert.equal((h.match(/class="tile /g) || []).length, D.locations.length);
  const best = h.match(/id="bets-h">[\s\S]*?<\/section>/)[0]; for (const l of N) assert.ok(!best.includes(`spot/${l.id}/`), l.id);
  for (const l of D.locations) assert.ok(R.spot(D, l, { now, root: "../../" }).length > 2000);
});
test("both regions list Nordic centers and free trails", () => { for (const X of [T, A]) for (const k of ["resort", "tour"]) assert.ok(X.locations.some(l => l.nordic && l.kind === k)); });
