// Checks every live source for Is ADK In?.   npm run probe
import { readFile } from "node:fs/promises";
import { fetchWeather, setTimezone } from "../src/sources/openmeteo.js";
import { fetchLiftStatus } from "../src/sources/lifts.js";
import { fetchDec, noticesFor } from "../src/sources/dec.js";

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

console.log("DEC backcountry pages");
try {
  const d = await fetchDec();
  ok(`updated ${d.date}, stake ${d.stake ? `${d.stake.depth}" on ${d.stake.date}` : "MISSING"}, avalanche level ${d.avalanche.level ?? "not mentioned"}${d.advisory ? `, advisory: ${d.advisory.slice(0, 90)}` : ""}`);
  for (const l of locations.filter(x => x.dec)) { const n = noticesFor(l, d); if (n.closed || n.notices.length) ok(`${l.name}: ${(n.closed ? "CLOSED: " : "") + (n.closed || n.notices[0]).slice(0, 120)}`); }
} catch (e) { bad(e.message); }

console.log("Ski areas");
for (const l of locations.filter(x => x.kind === "resort")) {
  const s = await fetchLiftStatus(l);
  if (s.errors) bad(`${l.name}: ${s.errors.join("; ")}`);
  else ok(`${l.name}: ${s.notOpenYet ? "not open" : `${l.nordic ? "Nordic, open, " : `${s.liftsOpen}/${s.liftsTotal ?? "?"} lifts, `}${s.trailsOpen ?? "?"}/${s.trailsTotal ?? "?"} trails`}${s.reportedBase != null ? `, base to ${s.reportedBase}"` : ""} (${s.source})`);
}
