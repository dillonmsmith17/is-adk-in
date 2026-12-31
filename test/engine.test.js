import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluate, aspectsFor, vectorMeanDir } from "../src/engine.js";
import { bands } from "../src/bands.js";
import { applyManual } from "../src/sources/lifts.js";
import * as F from "./fixture.js";

// The shared engine logic is tested against the Tahoe setup it was built on (default RULES, Tahoe elevations).
const { locations } = JSON.parse(readFileSync(new URL("./regions/is-tahoe-in/locations.json", import.meta.url)));
const loc = id => locations.find(l => l.id === id);
const run = (id, extra = {}) => { const l = loc(id); return evaluate(l, F.wx(l), { ...F.opts(l), ...extra }); };
// Deep-copy a location's weather and edit today's ski-hours gusts.
const withGust = (id, top, core) => {
  const l = loc(id), w = structuredClone(F.wx(l));
  for (let h = 6 * 24 + 9; h < 6 * 24 + 16; h++) { w.top.hours.gust[h] = top; w.core.hours.gust[h] = core; }
  return evaluate(l, w, F.opts(l));
};

/* ---- bands & snow line ---- */
test("core band defaults to 25–85% of resort vertical", () => {
  const b = bands(loc("palisades-olympic"));
  assert.equal(b.coreLo, Math.round(6200 + .25 * 2850));
  assert.equal(b.coreHi, Math.round(6200 + .85 * 2850));
});

test("rain line above the core band means a rain crust and a NO", () => {
  const r = run("boreal");
  assert.equal(r.snowLine.hit, "most");
  assert.match(r.surface, /^Rain/);
  assert.equal(r.yes, false);
});

test("rain line through the lower mountain flags it and adds a stay-high qualifier", () => {
  const r = run("sugar-bowl");
  assert.equal(r.snowLine.hit, "lower");
  assert.ok(r.flags.some(f => f.kind === "rain"));
  assert.match(r.qual, /Stay above/);
});

test("high spot stays all snow", () => {
  assert.equal(run("carson-pass").snowLine.hit, "none");
});

/* ---- overnight & tomorrow ---- */
test("overnight snow counts 4pm yesterday to 8am today and leads the tile reason", () => {
  const r = run("palisades-olympic");
  assert.ok(r.overnight >= 3);
  assert.match(r.why, /overnight/);
});

test("tomorrow verdict is produced from forecast data", () => {
  const r = run("kirkwood");
  assert.equal(r.tomorrow.date, F.DATES[7]);
  assert.equal(typeof r.tomorrow.yes, "boolean");
});

/* ---- wind ---- */
test("wind from SW loads NE aspects and scours SW", () => {
  const a = aspectsFor(225);
  assert.deepEqual(a.loaded, ["N", "NE", "E"]);
  assert.deepEqual(a.scoured, ["S", "SW", "W"]);
  assert.equal(Math.round(vectorMeanDir([350, 10])), 0);
});

test("exposed skin track is a NO in ridge gusts; sheltered one gets a flag instead", () => {
  const exposed = withGust("castle-peak", 50, 30);
  assert.ok(exposed.trace.some(t => t.s === "bad" && /Summit gusts/.test(t.t)));
  const sheltered = withGust("mt-judah", 50, 30);
  assert.equal(sheltered.yes, true);
  assert.ok(sheltered.flags.some(f => f.kind === "wind"));
});

test("resort: summit gusts flag upper-lift holds; mid-mountain gusts are a NO", () => {
  assert.ok(withGust("kirkwood", 55, 35).flags.some(f => /hold/.test(f.text)));
  const r = withGust("kirkwood", 70, 62);
  assert.equal(r.yes, false); assert.equal(r.why, "Wind holds likely");
});

/* ---- roads, avalanche obs, base ---- */
test("chain control flags; full closure is a NO", () => {
  assert.ok(run("sugar-bowl").flags.some(f => /Chains on 80 \(R1\)/.test(f.text)));
  const r = run("sugar-bowl", { roads: { "80": { status: "CLOSED", where: "Donner Summit" } } });
  assert.equal(r.yes, false); assert.equal(r.why, "I-80 closed");
});

test("recent nearby avalanche with Considerable danger vetoes; a distant one does not", () => {
  assert.equal(run("castle-peak").why, "Recent avalanche nearby");
  assert.ok(!run("tallac").flags.some(f => /Recent avalanche/.test(f.text)));
});

test("High danger vetoes a tour", () => {
  const r = run("mt-judah", { avy: { ...F.SAMPLE_AVY, atl: 4, ntl: 4 } });
  assert.equal(r.yes, false); assert.match(r.why, /High/);
});

test("low station depth is scaled up to the core band, capped", () => {
  const r = run("castle-peak", { station: { depth: 20, elev: 6000, date: "x", triplet: "428:CA:SNTL" } });
  assert.ok(r.depth > 20 && r.depth <= 32);
  assert.match(r.depthSource, /scaled/);
});

test("resort gates: closed, barely open, groomers only", () => {
  assert.equal(run("heavenly").why, "Lifts not spinning");
  assert.equal(run("mt-rose", { lifts: { liftsOpen: 1, liftsTotal: 8, source: "t" } }).why, "Barely open");
  assert.equal(run("northstar", { lifts: { liftsOpen: 4, liftsTotal: 20, groomersOnly: true, source: "t" } }).surface, "Packed groomers");
});

/* ---- parsers ---- */
