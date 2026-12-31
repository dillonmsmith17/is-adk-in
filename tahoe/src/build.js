// Pulls every source, runs the engine, and writes the whole site to public/: data.json plus a real,
// pre-rendered page for the front page, every spot and "how it works". Any single source can fail without
// killing the build. Failures are recorded and shown on the site.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fetchWeather, setTimezone, TODAY_INDEX } from "./sources/openmeteo.js";
import { fetchSnowDepth } from "./sources/snotel.js";
import { fetchSnow } from "./sources/snow.js";
import { fetchLiftStatus, resolveLifts } from "./sources/lifts.js";
import { fetchRoads } from "./sources/roads.js";
import { fetchDec, withDecCache } from "./sources/dec.js";
import { fetchCenter, inZone } from "./sources/avalanche.js";
import { fetchAlerts, alertsFor } from "./sources/alerts.js";
import { evaluate, RULES, DNAME } from "./engine.js";
import { report } from "./report.js";
import { setAgent } from "./http.js";
import { writeSite } from "./pages.js";

const root = new URL("../", import.meta.url);
const readJson = async p => JSON.parse(await readFile(new URL(p, root), "utf8"));
const DAY_FIELDS = ["date", "yes", "why", "qual", "surface", "surfWhy", "trace", "flags", "band", "s24", "s72", "s7", "overnight", "fc5", "depth", "depthSource", "snowLine", "density", "wind", "hours", "score", "measured72"];
const pick = (o, ks) => Object.fromEntries(ks.filter(k => o[k] !== undefined).map(k => [k, o[k]]));

export const localNow = (tz, d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) + Number(p.minute) / 60 };
};

export function assemble({ site = {}, regions, locations, overrides = {}, weather, depths, avy, dec = null, snow = null, alerts = null, obs, roads, lifts, issues = [], sources = [], history = {}, todayIndex = TODAY_INDEX, rules = {}, now = new Date() }) {
  // Reused weather can predate a newly added spot. Leave those off this run instead of failing the build.
  const missing = locations.filter(l => !weather[l.id]);
  if (missing.length) {
    issues.push(`No weather yet for ${missing.map(l => l.name).join(", ")}. They'll appear on the next update.`);
    lifts = lifts?.filter((_, i) => weather[locations[i].id]); locations = locations.filter(l => weather[l.id]);
  }
  const byZone = !!site.sources?.avalancheByZone;
  const results = locations.map((loc, i) => {
    const st = depths?.[loc.snotel], g = snow?.spots?.[loc.id];
    const station = st ? { depth: st.depth, elev: st.elev ?? null, date: st.date, triplet: loc.snotel, label: st.name ? `${st.name.replace(/^Css\b/, "CSS")} SNOTEL` : undefined } : null;
    const ground = g && { grid: true, depth: g.depth, elev: null, date: g.date, rise2: g.rise2, rise3: g.rise3, unchecked: snow.checked === false, nearMax: g.near.length >= 2 ? Math.max(...g.near.map(m => m.depth)) : null, label: `NOAA's daily snow grid${g.k > 1.05 || g.k < 0.95 ? `, adjusted ${g.k > 1 ? "up" : "down"} ${Math.round(Math.abs(g.k - 1) * 100)}% to match nearby observers` : ""}` };
    const A = avy && (!byZone || inZone(loc, avy.polygon)) ? avy : null, L = lifts?.[i];
    if (L?.errors?.length) issues.push(`${loc.name}'s ${loc.nordic ? "trail" : "lift"} report didn't load (${L.errors.join("; ")}).`);
    else if (L?.reason === "error") issues.push(`${loc.name}'s ${loc.nordic ? "trail" : "lift"} report didn't load. Using the reading from ${L.unconfirmed}.`);
    const r = evaluate(loc, weather[loc.id], { today: todayIndex, station: ground || station, avy: A?.rated === false ? null : A, dec, alerts, lifts: L, manual: overrides[loc.id] || {}, roads, obs, rules });
    return { id: loc.id, name: loc.name, kind: loc.kind, region: loc.region, lat: loc.lat, lon: loc.lon, top: loc.top, base: loc.base ?? null, trailhead: loc.trailhead ?? null,
      note: loc.note ?? null, dec: loc.dec ?? null, near: !!loc.near, nordic: !!loc.nordic, site: loc.site ?? null, avyZone: !!A, measured: g?.near || [], routes: loc.routes || [], skinTrack: loc.skinTrack ?? null,
      bands: r.bands, series: r.series, lifts: r.lifts, history: history[loc.id] || null,
      days: r.days.map(d => ({ ...pick(d, DAY_FIELDS), report: report(loc, d) })) };
  });
  const today = results[0]?.days[0]?.date;
  return { version: 2, generatedAt: now.toISOString(), site: pick(site, ["id", "name", "lead", "place", "all", "repo", "url", "tagline", "signature", "sister", "near", "timezone", "avalancheName", "limits", "description", "themeColor"]),
    rules: pick({ ...RULES, ...rules }, ["resortMinBase", "tourMinBase", "minLifts", "minTerrainPct", "resortWindNo", "resortUpperHoldGust", "tourExposedGust", "tourCoreGustNo", "powder72", "powderMaxHi", "stormLoad", "windLoad", "windLoadGust"]),
    regions, avalanche: avy && { ...avy, polygon: undefined }, dec: dec && { date: dec.date, stake: dec.stake, avalanche: dec.avalanche, advisory: dec.advisory },
    banner: bannerFor({ avy, dec, alerts, locations, today, site, tz: rules.utcOffset }), roads: roads || null, issues, sources, locations: results };
}

// The one region-wide hazard worth interrupting the front page for.
export function bannerFor({ avy, dec, alerts, locations, today, site, tz }) {
  const max = avy?.rated ? Math.max(avy.atl ?? 0, avy.ntl ?? 0, avy.btl ?? 0) : 0, out = [];
  if (max >= 4 || avy?.warning) out.push({ kind: "avy", text: `Avalanche danger is ${DNAME[max] || "High"}${avy.outlook ? " in the latest outlook" : ""}. ${max === 5 ? "Stay out of avalanche terrain, and out from under it." : "Tours in avalanche terrain are a NO."}`, link: avy.link, cta: "Read the forecast" });
  else if (dec?.advisory && locations.some(l => l.dec)) out.push({ kind: "avy", text: `DEC, ${short(dec.date)}: ${dec.advisory}`, link: "https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry", cta: "Read the notice" });
  const seen = new Map();
  if (today) for (const l of locations) for (const a of alertsFor(l, alerts, today, tz)) if (/Warning$/.test(a.event) && !a.event.startsWith("Avalanche")) seen.set(a.event, (seen.get(a.event) || 0) + 1);
  if (seen.size) out.push({ kind: "nws", text: `In effect today: ${[...seen].sort((a, b) => b[1] - a[1]).map(([e, c]) => `${e}${c < locations.length ? ` (${c} spots)` : ""}`).join(", ")}.`, link: "https://www.weather.gov/", cta: "National Weather Service" });
  return out;
}
const short = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// Last good weather is kept in .cache/ (persisted between runs by actions/cache). If Open-Meteo doesn't
// answer, reuse it when it's under 6 hours old and from the same local day, so the rest still updates.
const CACHE = new URL(".cache/weather.json", root);
export async function withWeatherCache(weather, issues, { maxAgeH = 6, now = new Date(), path = CACHE, tz = "America/New_York" } = {}) {
  if (weather) {
    await mkdir(new URL(".", path), { recursive: true });
    await writeFile(path, JSON.stringify({ at: now.toISOString(), weather }));
    return weather;
  }
  try {
    const c = JSON.parse(await readFile(path, "utf8"));
    const ageMin = Math.round((now - new Date(c.at)) / 60000), first = Object.values(c.weather)[0];
    if (ageMin <= maxAgeH * 60 && first?.core?.days?.[TODAY_INDEX]?.date === localNow(tz, now).date) {
      const i = issues.findIndex(x => x.startsWith("Open-Meteo"));
      const why = i >= 0 ? issues.splice(i, 1)[0].replace(/^Open-Meteo:\s*/, "") : "no response";
      issues.push(`Weather is from ${ageMin < 90 ? `${ageMin} min` : `${Math.round(ageMin / 60)} hr`} ago; Open-Meteo didn't respond this run (${why}).`);
      return c.weather;
    }
  } catch { /* no cache yet */ }
  return null;
}

const readCache = async f => { try { return JSON.parse(await readFile(new URL(`.cache/${f}`, root), "utf8")); } catch { return {}; } };
const writeCache = async (f, o) => { await mkdir(new URL(".cache/", root), { recursive: true }); await writeFile(new URL(`.cache/${f}`, root), JSON.stringify(o)); };

// Season log: one verdict per spot per day, taken from daytime runs. The last one before 4 pm stands.
export function logDay(log, locations, { date, hour }, keep = 200) {
  if (hour >= 7 && hour < 16) for (const l of locations) { const h = (log[l.id] ||= {}); h[date] = l.days[0].yes ? 1 : 0; for (const d of Object.keys(h).sort().slice(0, -keep)) delete h[d]; }
  return log;
}

export async function build() {
  const { regions, locations } = await readJson("config/locations.json"), { overrides = {} } = await readJson("config/manual-status.json"), site = await readJson("config/region.json");
  const tz = site.timezone, S = site.sources, now = new Date(), local = localNow(tz, now), issues = [], sources = [];
  setTimezone(tz); setAgent(site.name, site.repo);
  const track = async (name, link, p, what) => {
    try { const v = await p; sources.push({ name, link, ok: true, note: what?.(v) || null }); return v; }
    catch (e) { issues.push(`${name}: ${e.message}`); sources.push({ name, link, ok: false, note: "Didn't load this run" }); return null; }
  };
  const skip = Promise.resolve(null);
  let [weather, avy, alerts, decNow, roads, ...raw] = await Promise.all([
    track("Open-Meteo", "https://open-meteo.com/", fetchWeather(locations), () => "Hourly weather at two elevations per spot"),
    S.avalanche ? track(site.avalancheName.replace(/^./, c => c.toUpperCase()), "https://avalanche.org/", fetchCenter(S.avalanche), a => a.rated ? (a.outlook ? "Between forecasts, using the last outlook" : "Current forecast") : `No current rating${a.published ? `, last post ${a.published.slice(0, 10)}` : ""}`) : skip,
    S.alerts ? track("National Weather Service alerts", "https://www.weather.gov/", fetchAlerts(S.alerts), a => `${a.length} winter alert${a.length === 1 ? "" : "s"} in ${S.alerts.replace(/,/g, ", ")}`) : skip,
    S.dec ? track("NYS DEC backcountry notices", "https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry", fetchDec(), d => `Updated ${d.date}`) : skip,
    S.roads === "caltrans" ? track("Caltrans chain controls and closures", "https://roads.dot.ca.gov/", fetchRoads()) : skip,
    ...locations.map(l => fetchLiftStatus(l, overrides[l.id]).catch(e => ({ errors: [e.message] })))
  ]);
  weather = await withWeatherCache(weather, issues, { tz });
  if (!weather) throw new Error(`Weather is required and failed, and there's no recent cached copy. ${issues.join("; ")}`);
  const dec = S.dec ? await withDecCache(decNow, issues, new URL(".cache/dec.json", root)) : null;
  let depths = S.snow === "snotel" ? await track("NRCS SNOTEL stations", "https://www.nrcs.usda.gov/wps/portal/wcc/home/", fetchSnowDepth(locations), d => `${Object.keys(d).length} stations`) : null;
  if (S.snow === "snotel") {   // depths move slowly, so a reading up to three days old beats none
    if (depths) await writeCache("depths.json", { at: local.date, depths });
    else { const c = await readCache("depths.json"); if (c.at && (Date.parse(local.date) - Date.parse(c.at)) / 864e5 <= 3) { depths = c.depths; issues.push(`Using SNOTEL depths from ${c.at}.`); } }
  }
  const snow = S.snow === "snodas" ? await track("NOAA SNODAS and snow observers", "https://nsidc.org/data/g02158", fetchSnow(locations, { today: local.date, stake: dec?.stake, path: new URL(".cache/snow.json", root), issues }), s => s && `Grid for ${s.date}, ${s.observers} observers`) : null;

  // Lift boards: off-hours, use the last daytime reading.
  const memo = await readCache("lifts.json"), lifts = raw.map((st, i) => { const r = resolveLifts(st, memo[locations[i].id], local); if (locations[i].kind === "resort") memo[locations[i].id] = r.memo; return r.status; });
  await writeCache("lifts.json", memo);
  const resorts = locations.filter(l => l.kind === "resort" && l.operator !== "snowonly").length, bad = lifts.filter(l => l?.errors?.length).length;
  sources.push({ name: "Lift and trail reports", link: null, ok: bad === 0, note: `${resorts - bad} of ${resorts} loaded` });

  const log = await readCache("history.json");
  const args = { site, regions, locations, overrides, weather, depths, avy, dec, snow, alerts, obs: null, roads, lifts, sources, rules: site.rules, now };
  const first = assemble({ ...args, issues: [] });
  logDay(log, first.locations, local); await writeCache("history.json", log);
  const out = assemble({ ...args, issues, history: log });
  await writeSite(out, root);

  console.log(`Built ${out.locations.length} spots at ${local.date} ${local.hour.toFixed(1)}h local: ${out.locations.filter(r => r.days[0].yes).length} in. ${issues.length} note(s).`);
  for (const s of sources) console.log(`  ${s.ok ? "✓" : "✕"} ${s.name}${s.note ? `: ${s.note}` : ""}`);
  for (const s of issues) console.log("  -", s);
  for (const b of out.banner) console.log("  !", b.text);
  console.log("\nVerdicts (today, next two days | overnight, 72 h, base | surface | reason):");
  for (const r of out.locations) { const d = r.days[0]; console.log(`  ${r.id.padEnd(18)} ${r.days.map(x => x.yes ? "YES" : "no ").join(" ")} | ${String(Math.round(d.overnight)).padStart(2)}" ${String(Math.round(d.s72)).padStart(3)}" ${String(d.depth).padStart(4)}" | ${d.surface.padEnd(15)} | ${d.score ? `[${d.score}] ` : ""}${d.why}${r.lifts?.unconfirmed ? ` (lifts ${r.lifts.unconfirmed})` : ""}`); }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) build().catch(e => { console.error(e); process.exit(1); });
