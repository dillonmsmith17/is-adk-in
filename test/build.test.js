import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { withWeatherCache, assemble } from "../src/build.js";
import { readFileSync } from "node:fs";
import * as F from "./fixture.js";

const tmp = () => pathToFileURL(join(mkdtempSync(join(tmpdir(), "wx-")), "weather.json"));
const wx = date => ({ "mt-rose": { core: { days: Array.from({ length: 12 }, (_, i) => ({ date: i === 6 ? date : "x" })) } } });
// 10 am Pacific on Nov 21
const now = new Date("2026-11-21T18:00:00Z");

test("fresh weather is saved and returned", async () => {
  const path = tmp(), issues = [];
  assert.ok(await withWeatherCache(wx("2026-11-21"), issues, { now, path }));
  assert.equal(issues.length, 0);
});

test("when Open-Meteo fails, recent same-day weather is reused with a note", async () => {
  const path = tmp();
  await withWeatherCache(wx("2026-11-21"), [], { now: new Date(now - 40 * 60000), path });
  const issues = ["Open-Meteo: fetch failed (UND_ERR_CONNECT_TIMEOUT)"];
  const w = await withWeatherCache(null, issues, { now, path });
  assert.ok(w);
  assert.equal(issues.length, 1);
  assert.match(issues[0], /Weather is from 40 min ago.*UND_ERR_CONNECT_TIMEOUT/);
});

test("cached weather older than 6 hours or from another day is not used", async () => {
  const old = tmp();
  await withWeatherCache(wx("2026-11-21"), [], { now: new Date(now - 7 * 3600000), path: old });
  assert.equal(await withWeatherCache(null, [], { now, path: old }), null);
  const yday = tmp();
  await withWeatherCache(wx("2026-11-20"), [], { now: new Date(now - 60000), path: yday });
  assert.equal(await withWeatherCache(null, [], { now, path: yday }), null);
});

test("no cache at all returns null", async () => {
  assert.equal(await withWeatherCache(null, [], { now, path: tmp() }), null);
});

test("a spot missing from reused weather is left off with a note, not a failed build", () => {
  const { regions, locations } = JSON.parse(readFileSync(new URL("./regions/is-adk-in/locations.json", import.meta.url)));
  const [a, b] = locations.filter(l => l.kind === "resort"), issues = [];
  const out = assemble({ regions, locations: [a, b], weather: { [b.id]: F.wx(b) }, lifts: [{ liftsOpen: 1, source: "wrong" }, { liftsOpen: 7, source: "right" }], issues });
  assert.deepEqual(out.locations.map(l => l.id), [b.id]); assert.equal(out.locations[0].lifts.source, "right");
  assert.ok(issues.some(i => i.includes(a.name)));
});
