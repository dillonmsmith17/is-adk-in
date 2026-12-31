// Builds public/ from sample weather plus the saved iSkiNY snapshot, no network needed. `npm run demo && npm run serve`
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { assemble } from "../src/build.js";
import { parseIskiny, cardToStatus } from "../src/sources/resorts.js";
import { applyManual } from "../src/sources/lifts.js";
import * as P from "../src/sources/regional.js";
import { parseDec } from "../src/sources/dec.js";
import * as F from "../test/fixture.js";

const root = new URL("../", import.meta.url);
const read = async p => JSON.parse(await readFile(new URL(p, root), "utf8"));
const { regions, locations } = await read("config/locations.json");
const { overrides = {} } = await read("config/manual-status.json");
const region = await read("config/region.json");
const gz = async f => gunzipSync(await readFile(new URL(`test/fixtures/${f}.gz`, root))).toString("utf8");
const cards = { ...parseIskiny(await gz("iskiny-catskills.html")), ...parseIskiny(await gz("iskiny-hudson.html")), ...parseIskiny(await gz("iskiny.html")) };
const at = new Date("2026-12-31T19:00:00Z");
const pages = { skivermont: await gz("skivermont.html"), jiminy: JSON.parse(await gz("jiminy.json")), berkshireeast: await gz("berkshireeast.html"), butternut: await gz("butternut.html"), bousquet: await gz("bousquet.html") };
const parse = { skivermont: P.parseSkiVermont, jiminy: P.parseJiminy, berkshireeast: P.parseBerkshireEast, butternut: P.parseButternut, bousquet: P.parseBousquet };
const statusOf = l => l.operator === "iskiny" ? cardToStatus(cards[l.iskiny], l) : parse[l.operator](pages[l.operator], l, at);
const dec = parseDec(await gz("dec-main.html"), await gz("dec-info.html"));
// The sample storm was written for Sierra elevations: run it 4,500 ft higher, then shift the freezing level back.
const UP = 4500, up = l => ({ ...l, top: l.top + UP, base: l.base && l.base + UP, trailhead: l.trailhead && l.trailhead + UP, core: l.core && l.core.map(x => x + UP) });
const weather = Object.fromEntries(locations.map(l => {
  const w = structuredClone(F.wx(up(l)));
  for (const p of [w.core, w.top]) p.hours.freezeFt = p.hours.freezeFt.map(v => v - UP);
  w.core.hours.depthIn = w.core.hours.time.map((_, i) => 8 + Math.min(i, 160) / 160 * 22);
  return [l.id, w];
}));
const lifts = locations.map(l => l.kind === "resort" ? applyManual(statusOf(l), overrides[l.id]) : null);
dec.date = Object.values(weather)[0].core.days[6].date; dec.stake = null;
const out = assemble({ regions, dec, locations, overrides, weather, lifts, todayIndex: 6, rules: region.rules,
  issues: ["Demo: sample storm weather with resort status from a saved iSkiNY report. Not live conditions."] });
out.siteName = region.name;
await mkdir(new URL("public/", root), { recursive: true });
await writeFile(new URL("public/data.json", root), JSON.stringify(out));
for (const f of ["index.html", "app.js"]) await copyFile(new URL(`site/${f}`, root), new URL(`public/${f}`, root));
console.log(`Demo built: ${out.locations.filter(r => r.yes).length}/${out.locations.length} in.`);

