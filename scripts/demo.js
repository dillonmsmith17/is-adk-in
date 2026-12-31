// Builds public/ from sample storm weather, no network needed.   npm run demo && npm run serve
import { readFile } from "node:fs/promises";
import { assemble } from "../src/build.js";
import { writeSite } from "../src/pages.js";
import * as F from "../test/fixture.js";

const root = new URL("../", import.meta.url), read = async p => JSON.parse(await readFile(new URL(p, root), "utf8"));
const { regions, locations } = await read("config/locations.json"), site = await read("config/region.json");
// The sample storm was written for Sierra elevations. For low mountains, run it higher and shift the freezing level back.
const UP = Math.max(...locations.map(l => l.top)) < 7000 ? 4500 : 0, up = l => ({ ...l, top: l.top + UP, base: l.base && l.base + UP, trailhead: l.trailhead && l.trailhead + UP, core: l.core && l.core.map(x => x + UP) });
const weather = Object.fromEntries(locations.map((l, k) => {
  const w = structuredClone(F.wx(up(l)));
  for (const p of [w.core, w.top]) p.hours.freezeFt = p.hours.freezeFt.map(v => v - UP - (k % 3) * 1200);
  w.core.hours.depthIn = w.core.hours.time.map((_, i) => 8 + Math.min(i, 160) / 160 * (12 + k % 5 * 6));
  return [l.id, w];
}));
const lifts = locations.map((l, k) => l.kind !== "resort" ? null : l.nordic ? { manualOpen: true, trailsOpen: 20, source: "demo" } : { liftsOpen: k % 4 ? 6 : 0, liftsTotal: 10, terrainPct: k % 4 ? 55 : 0, reportedBase: 30, source: "demo" });
const out = assemble({ site, regions, locations, weather, lifts, rules: site.rules, now: new Date(`${Object.values(weather)[0].core.days[6].date}T18:00:00Z`), issues: ["Demo: sample storm weather, not live conditions."] });
await writeSite(out, root);
console.log(`Demo built: ${out.locations.filter(r => r.days[0].yes).length}/${out.locations.length} in.`);
