// Adirondack-specific engine behaviour: region rules, per-location overrides, modeled snow depth.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluate } from "../src/engine.js";
import * as F from "./fixture.js";

const { locations } = JSON.parse(readFileSync(new URL("./regions/is-adk-in/locations.json", import.meta.url)));
const region = JSON.parse(readFileSync(new URL("./regions/is-adk-in/region.json", import.meta.url)));
const loc = id => locations.find(l => l.id === id);
// Sample weather plus a modeled snow depth (inches) at every hour.
const wx = (l, depth = 30) => { const w = structuredClone(F.wx(l)); w.core.hours.depthIn = w.core.hours.time.map(() => depth); return w; };
const run = (id, o = {}) => evaluate(loc(id), wx(loc(id), o.depth), { today: 6, avy: null, lifts: o.lifts ?? null, manual: o.manual ?? {}, rules: region.rules, ...o });

test("Adirondack treeline: Marcy (5,344 ft) is above treeline, Bennies (3,800 ft) near it", () => {
  assert.equal(run("marcy").band, "atl");
  assert.equal(run("bennies").band, "ntl");
  assert.equal(run("jackrabbit").band, "btl");
});

test("modeled snow depth is used where there is no station", () => {
  const r = run("wright", { depth: 26 });
  assert.equal(r.depth, 26); assert.match(r.depthSource, /modeled snow depth/);
});

test("trail tours ski on a foot of snow; slides need the full 20 in", () => {
  assert.ok(!run("marcy-dam", { depth: 14 }).trace.some(t => t.s === "bad" && /^Base/.test(t.t)));
  assert.equal(run("dix", { depth: 14 }).why, "Base only ~14\"");
});

test("no avalanche center: tours carry the DEC note instead of a rating", () => {
  const r = run("gothics");
  assert.ok(r.trace.some(t => t.t === "No avalanche rating" && /DEC/.test(t.d)));
});

test("a manual trail closure makes the tour a NO with a front-page flag", () => {
  const r = run("avalanche-pass", { manual: { trailClosed: "Closed after the July 2025 slide." } });
  assert.equal(r.yes, false); assert.equal(r.why, "Trail closed");
  assert.ok(r.flags.some(f => /closed/i.test(f.text)));
  assert.equal(r.tomorrow.yes, false);
});

test("a one-lift hill counts as open with its single lift", () => {
  const r = run("pisgah", { lifts: { liftsOpen: 1, liftsTotal: null, reportedBase: 18, source: "test" } });
  assert.ok(!r.trace.some(t => t.s === "bad" && /lifts/.test(t.t)));
});
