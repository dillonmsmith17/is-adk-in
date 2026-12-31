// DEC notices, parsed from real pages saved 2026-12-31 (2+ ft storm, Considerable danger).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseDec, avalancheLevel, noticesFor } from "../src/sources/dec.js";
import { evaluate } from "../src/engine.js";
import * as F from "./fixture.js";

const gz = f => gunzipSync(readFileSync(new URL(`fixtures/${f}.html.gz`, import.meta.url))).toString("utf8");
const dec = parseDec(gz("dec-main"), gz("dec-info"));
const { locations } = JSON.parse(readFileSync(new URL("./regions/is-adk-in/locations.json", import.meta.url)));
const { rules } = JSON.parse(readFileSync(new URL("./regions/is-adk-in/region.json", import.meta.url)));
const loc = id => locations.find(l => l.id === id);
const wx = l => { const w = structuredClone(F.wx(l)); w.core.hours.depthIn = w.core.hours.time.map(() => 30); return w; };
const run = (id, d) => { const l = loc(id), w = wx(l), today = w.core.days[6].date; return evaluate(l, w, { today: 6, rules, dec: d && { ...d, date: d.date === dec.date ? today : d.date, stake: d.stake && { ...d.stake, date: today } } }); };
const quiet = { ...dec, avalanche: { level: null, text: null }, advisory: null };

test("reads the date, stake, avalanche level and advisory", () => {
  assert.equal(dec.date, "2026-12-31");
  assert.deepEqual([dec.stake.depth, dec.stake.date, dec.stake.elev], [24, "2026-12-31", 2750]);
  assert.equal(dec.avalanche.level, 3); assert.match(dec.avalanche.text, /Considerable/);
  assert.match(dec.advisory, /staying out of the backcountry/);
});
test("avalanche wording variants", () => {
  assert.equal(avalancheLevel("Avalanche danger is High above treeline"), 4);
  assert.equal(avalancheLevel("Moderate avalanche risk"), 2);
  assert.equal(avalancheLevel("Carry a beacon in avalanche terrain"), null);
});
test("a High Peaks stay-out notice plus Considerable is a NO today and tomorrow, with a front-page flag", () => {
  for (const id of ["gothics", "bennies", "dix", "wright", "marcy", "avalanche-pass"]) {
    const r = run(id, dec);
    assert.equal(r.yes, false, id); assert.equal(r.tomorrow.yes, false, id);
    assert.ok(r.trace.some(t => /Considerable/.test(t.t)), id);
    assert.ok(r.flags.some(f => f.kind === "avy"), id);
  }
});
test("the stay-out advisory also stops Marcy Dam, but not front-country trails", () => {
  assert.equal(run("marcy-dam", dec).yes, false);
  assert.ok(!run("jackrabbit", dec).trace.some(t => t.s === "bad" && /staying out/.test(t.t)));
});
test("no DEC page, or an old one, is never a YES in avalanche terrain", () => {
  assert.equal(run("bennies", null).yes, false);
  assert.equal(run("bennies", { ...dec, date: "2020-01-01" }).yes, false);
});
test("a quiet DEC notice doesn't block by itself", () => {
  assert.ok(!run("bennies", quiet).trace.some(t => t.s === "bad" && /DEC|Avalanche danger/.test(t.t)));
});
test("the stake sets the base and is named", () => assert.match(run("marcy-dam", quiet).depthSource, /Lake Colden stake/));
test("closed campsites are not a closed trail", () => assert.equal(noticesFor(loc("avalanche-pass"), dec).closed, null));
test("layout change throws instead of reading as all clear", () => assert.throws(() => parseDec("<p>x</p>", "<p>y</p>"), /layout/));
test("a storm with a freezing level at the ground never shows a negative rain line", () => {
  const l = loc("whiteface"), w = wx(l); for (const p of [w.core, w.top]) p.hours.freezeFt = p.hours.freezeFt.map(() => 0);
  const r = evaluate(l, w, { today: 6, rules });
  assert.ok(r.snowLine.line >= 0); assert.equal(r.snowLine.hit, "none"); assert.ok(!r.trace.some(t => /-1,?000/.test(t.d)));
});
test("easy-access corridor trails carry the advisory as a flag, remote ones are a NO", () => {
  assert.ok(run("boreas", dec).trace.some(t => t.s === "bad" && /staying out/.test(t.t)));
  const r = run("santanoni", dec); assert.ok(!r.trace.some(t => t.s === "bad" && /staying out/.test(t.t))); assert.ok(r.flags.some(f => /DEC/.test(f.text)));
  assert.ok(r.trace.some(t => /over-the-snow travel only/.test(t.d)));
});
test("an unplowed road closed to cars is not a closed ski trail", () => assert.equal(noticesFor(loc("boreas"), dec).closed, null));
