// Checks every live source for Is ADK In?.   npm run probe
import { readFile } from "node:fs/promises";
import { fetchWeather, setTimezone } from "../src/sources/openmeteo.js";
import { fetchIskiny, cardToStatus } from "../src/sources/resorts.js";

const root = new URL("../", import.meta.url);
const { locations } = JSON.parse(await readFile(new URL("config/locations.json", root), "utf8"));
const region = JSON.parse(await readFile(new URL("config/region.json", root), "utf8"));
setTimezone(region.timezone);
const ok = s => console.log(`  ✓ ${s}`), bad = s => console.log(`  ✕ ${s}`);

console.log("Open-Meteo (one spot)");
try {
  const l = locations.find(x => x.id === "marcy-dam");
  const w = (await fetchWeather([l]))[l.id];
  const d = w.core.hours.depthIn?.[6 * 24 + 8];
  ok(`${w.core.days.length} days, freezing level ${w.core.hours.freezeFt.some(x => x != null) ? "present" : "MISSING"}, modeled snow depth at Marcy Dam ${d == null ? "MISSING" : Math.round(d) + '"'}`);
} catch (e) { bad(e.message); }

console.log("iSkiNY Adirondack snow report");
try {
  const cards = await fetchIskiny();
  for (const l of locations.filter(x => x.kind === "resort")) {
    try { const s = cardToStatus(cards[l.iskiny], l); ok(`${l.name}: ${s.notOpenYet ? "not open" : `${s.liftsOpen} lifts, ${s.trailsOpen ?? "?"} trails`}${s.reportedBase != null ? `, base to ${s.reportedBase}"` : ""}${s.note ? ` | ${s.note.slice(0, 80)}` : ""}`); }
    catch (e) { bad(`${l.name}: ${e.message}`); }
  }
} catch (e) { bad(e.message); }
