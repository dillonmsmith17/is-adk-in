// Vermont and Berkshires parsers, against real pages saved 2026-12-31.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as P from "../src/sources/regional.js";
import { evaluate } from "../src/engine.js";
import * as F from "./fixture.js";

const fx = f => gunzipSync(readFileSync(new URL(`fixtures/${f}.gz`, import.meta.url))).toString("utf8");
const now = new Date("2026-12-31T19:00:00Z"), later = new Date("2027-01-06T19:00:00Z");
const { locations } = JSON.parse(readFileSync(new URL("./regions/is-adk-in/locations.json", import.meta.url)));
const { rules } = JSON.parse(readFileSync(new URL("./regions/is-adk-in/region.json", import.meta.url)));
const loc = id => locations.find(l => l.id === id);
const nums = s => [s.liftsOpen, s.liftsTotal, s.trailsOpen, s.trailsTotal];

test("Ski Vermont: every configured area reads its own numbers", () => {
  const h = fx("skivermont.html"), g = id => nums(P.parseSkiVermont(h, loc(id), now));
  assert.deepEqual(g("mount-snow"), [9, 19, 8, 86]);
  assert.deepEqual(g("stratton"), [9, 15, 32, 99]);
  assert.deepEqual(g("bromley"), [2, 9, 5, 47]);
  assert.deepEqual(g("magic"), [1, 5, 1, 50]);
});
test("stale numbers throw rather than reading as open", () => {
  assert.throws(() => P.parseSkiVermont(fx("skivermont.html"), loc("stratton"), later), /are from/);
  assert.throws(() => P.parseJiminy(JSON.parse(fx("jiminy.json")), null, later), /is from/);
});
test("Jiminy Peak feed", () => {
  const s = P.parseJiminy(JSON.parse(fx("jiminy.json")), null, now);
  assert.deepEqual([s.liftsOpen, s.liftsTotal, s.reportedBase], [3, 9, 15]); assert.ok(s.trailsOpen > 0 && s.trailsOpen < s.trailsTotal);
});
test("Berkshire East, Butternut and Bousquet", () => {
  assert.deepEqual(nums(P.parseBerkshireEast(fx("berkshireeast.html"))), [3, 6, 9, 44]);
  const b = P.parseButternut(fx("butternut.html"), null, now); assert.equal(b.liftsOpen, 0); assert.equal(b.notOpenYet, true);
  const q = P.parseBousquet(fx("bousquet.html")); assert.deepEqual([q.liftsOpen, q.liftsTotal], [0, 3]);
});
test("a changed page throws, so status is unknown and never a YES", () => {
  for (const f of [P.parseBerkshireEast, P.parseButternut, P.parseBousquet]) assert.throws(() => f("<html></html>"));
  assert.throws(() => P.parseSkiVermont("<html></html>", loc("stratton"), now)); assert.throws(() => P.parseJiminy({}, null, now));
  const l = loc("stratton"), r = evaluate(l, F.wx(l), { today: 6, rules, lifts: { errors: ["x"] } });
  assert.equal(r.yes, false); assert.equal(r.why, "Lift status unknown");
});
test("no base report: enough open trails counts as cover, a sliver doesn't", () => {
  const l = loc("stratton"), w = structuredClone(F.wx(l)); w.core.hours.depthIn = w.core.hours.time.map(() => 3);
  const run = pct => evaluate(l, w, { today: 6, rules, lifts: { liftsOpen: 9, liftsTotal: 15, terrainPct: pct, source: "t" } });
  assert.ok(!run(32).trace.some(t => t.s === "bad" && /^Base/.test(t.t)));
  assert.ok(run(9).trace.some(t => t.s === "bad" && /^Base/.test(t.t)));
});
test("Nordic centers are judged on being open and snow, not lifts", () => {
  const l = loc("van-ho"), w = structuredClone(F.wx(l)); w.core.hours.depthIn = w.core.hours.time.map(() => 8);
  const run = open => evaluate(l, w, { today: 6, rules, lifts: { manualOpen: open, liftsOpen: null, source: "t" } });
  assert.ok(!run(true).trace.some(t => t.s === "bad" && /lift|Base|Not open/i.test(t.t)));
  assert.equal(run(false).yes, false); assert.equal(run(false).why, "Not open");
});
