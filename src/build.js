// Pulls every source, runs the engine, writes public/data.json. Any single source can fail
// without killing the build; failures are recorded in data.json and shown on the site.
import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { fetchWeather, setTimezone, TODAY_INDEX } from "./sources/openmeteo.js";
import { fetchLiftStatus } from "./sources/lifts.js";
import { fetchDec, withDecCache } from "./sources/dec.js";
import { fetchSnow } from "./sources/snow.js";
import { fetchDecaf, inZone } from "./sources/avalanche.js";
import { fetchAlerts } from "./sources/alerts.js";
import { evaluate } from "./engine.js";

const root = new URL("../", import.meta.url);
const readJson = async p => JSON.parse(await readFile(new URL(p, root), "utf8"));

export function assemble({ regions, locations, overrides = {}, weather, depths, avy, dec = null, snow = null, alerts = null, obs, roads, lifts, issues = [], todayIndex = TODAY_INDEX, rules = {} }) {
  const noAdapter = [];
  // Reused weather can predate a newly added spot. Leave those off this run instead of failing the build.
  const missing = locations.filter(l => !weather[l.id]);
  if (missing.length) {
    issues.push(`No weather yet for ${missing.map(l => l.name).join(", ")}. They'll appear on the next update.`);
    lifts = lifts?.filter((_, i) => weather[locations[i].id]); locations = locations.filter(l => weather[l.id]);
  }
  const results = locations.map((loc, i) => {
    const st = depths?.[loc.snotel];
    const station = st ? { depth: st.depth, elev: st.elev ?? null, date: st.date, triplet: loc.snotel } : null;
    const g = snow?.spots?.[loc.id], A = avy?.polygon ? (inZone(loc, avy.polygon) ? avy : null) : avy;
    const ground = g && { grid: true, depth: g.depth, elev: null, date: g.date, rise2: g.rise2, rise3: g.rise3, label: `NOAA's daily snow grid${g.k > 1.05 || g.k < 0.95 ? `, adjusted ${g.k > 1 ? "up" : "down"} ${Math.round(Math.abs(g.k - 1) * 100)}% to match nearby observers` : ""}` };
    const L = lifts?.[i];
    if (L?.errors?.length) (L.errors.every(e => /no lift-status adapter/.test(e)) ? noAdapter : issues).push(L.errors.every(e => /no lift-status adapter/.test(e)) ? loc.name : `${loc.name} lifts: ${L.errors.join("; ")}`);
    const r = evaluate(loc, weather[loc.id], { today: todayIndex, station: ground || station, avy: A?.rated === false ? null : A, dec, alerts, lifts: L, manual: overrides[loc.id] || {}, roads, obs, rules });
    return { id: loc.id, name: loc.name, kind: loc.kind, region: loc.region, top: loc.top, base: loc.base ?? null, trailhead: loc.trailhead ?? null,
      note: loc.note ?? null, dec: loc.dec ?? null, near: !!loc.near, avyZone: !!A, measured: g?.near || [], nordic: !!loc.nordic, routes: loc.routes || [], skinTrack: loc.skinTrack ?? null, ...r };
  });
  if (noAdapter.length) issues.push(`No automatic lift status yet for ${noAdapter.join(", ")}. Verdicts there use snow and wind only.`);
  return { generatedAt: new Date().toISOString(), todayIndex, regions, avalanche: avy && { ...avy, polygon: undefined }, dec: dec && { date: dec.date, stake: dec.stake, avalanche: dec.avalanche, advisory: dec.advisory }, roads: roads || null, issues, locations: results };
}

// Last good weather is kept in .cache/ (persisted between runs by actions/cache). If Open-Meteo doesn't
// answer, reuse it when it's under 6 hours old and from the same local day, so the rest still updates.
const CACHE = new URL(".cache/weather.json", root);
let TZ = "America/New_York";
const laDate = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
export async function withWeatherCache(weather, issues, { maxAgeH = 6, now = new Date(), path = CACHE } = {}) {
  if (weather) {
    await mkdir(new URL(".", path), { recursive: true });
    await writeFile(path, JSON.stringify({ at: now.toISOString(), weather }));
    return weather;
  }
  try {
    const c = JSON.parse(await readFile(path, "utf8"));
    const ageMin = Math.round((now - new Date(c.at)) / 60000);
    const first = Object.values(c.weather)[0];
    if (ageMin <= maxAgeH * 60 && first?.core?.days?.[TODAY_INDEX]?.date === laDate(now)) {
      const i = issues.findIndex(x => x.startsWith("Open-Meteo"));
      const why = i >= 0 ? issues.splice(i, 1)[0].replace(/^Open-Meteo:\s*/, "") : "no response";
      issues.push(`Weather is from ${ageMin < 90 ? `${ageMin} min` : `${Math.round(ageMin / 60)} hr`} ago; Open-Meteo didn't respond this run (${why}).`);
      return c.weather;
    }
  } catch { /* no cache yet */ }
  return null;
}

export async function build() {
  const { regions, locations } = await readJson("config/locations.json");
  const { overrides = {} } = await readJson("config/manual-status.json");
  const region = await readJson("config/region.json");
  TZ = region.timezone; setTimezone(region.timezone);
  const issues = [];
  const settle = async (label, p) => { try { return await p; } catch (e) { issues.push(`${label}: ${e.message}`); return null; } };

  // Weather, DEC notices and avalanche center, NWS alerts, then resort status. Snow depth follows (it needs DEC's stake).
  let [weather, dec, avy, alerts, ...lifts] = await Promise.all([
    settle("Open-Meteo", fetchWeather(locations)),
    settle("DEC backcountry page", fetchDec()),
    settle("DEC avalanche center", fetchDecaf()),
    settle("NWS alerts", fetchAlerts()),
    ...locations.map(l => fetchLiftStatus(l, overrides[l.id]).catch(e => ({ errors: [e.message] })))
  ]);
  weather = await withWeatherCache(weather, issues);
  if (!weather) throw new Error(`Weather is required and failed, and there's no recent cached copy. ${issues.join("; ")}`);
  dec = await withDecCache(dec, issues, new URL(".cache/dec.json", root));
  const snow = await settle("Snow depth", fetchSnow(locations, { today: laDate(), stake: dec?.stake, path: new URL(".cache/snow.json", root), issues }));
  if (snow) console.log(`Snow grid ${snow.date}, ${snow.observers} observers. Avalanche center: ${avy?.rated ? "rated" : "no current rating"}. NWS alerts that matter: ${alerts?.length ?? "?"}.`);
  const depths = null, obs = null, roads = null;

  const out = assemble({ regions, locations, overrides, weather, depths, avy, dec, snow, alerts, obs, roads, lifts, issues, rules: region.rules });
  await mkdir(new URL("public/", root), { recursive: true });
  await writeFile(new URL("public/data.json", root), JSON.stringify(out));
  for (const f of ["index.html", "app.js"]) await copyFile(new URL(`site/${f}`, root), new URL(`public/${f}`, root));
  console.log(`Built data.json: ${out.locations.filter(r => r.yes).length}/${out.locations.length} in. ${issues.length} note(s).`);
  for (const s of issues) console.log("  -", s);
  console.log("\nVerdicts (today | tomorrow | new snow | surface | reason):");
  for (const r of out.locations) console.log(`  ${r.id.padEnd(18)} ${r.yes ? "YES" : "no "} | ${r.tomorrow?.yes ? "YES" : "no "} | ${String(Math.round(r.overnight)).padStart(2)}" overnight, ${String(Math.round(r.s72)).padStart(2)}" 72h | base ${String(r.depth).padStart(3)}" | ${r.surface.padEnd(15)} | ${r.why}`);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) build().catch(e => { console.error(e); process.exit(1); });
