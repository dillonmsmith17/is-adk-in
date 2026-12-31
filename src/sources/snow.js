// Snow on the ground, from measurements where there are any.
//   1. NOAA SNODAS: a daily 1 km snow-depth grid for the whole country (NSIDC G02158, about 19 MB a day).
//   2. Observers: NWS co-op and CoCoRaHS volunteers (via the Iowa Environmental Mesonet), DEC's Lake Colden
//      stake, and ADK's High Peaks Information Center trailhead reading.
// SNODAS runs about a third low here in real snow, consistently within an area, so each spot's grid value is
// scaled by what nearby observers measured. Checked on 69 observers left out one at a time (Dec 29-31, 2026):
// in real snow the average miss drops from 3.1" raw to 1.9" corrected, and most of the low bias goes away.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import { get, agent } from "../http.js";

const COLS = 6935, X0 = -124.729166666662, Y0 = 52.8708333333312, PER = 120;    // SNODAS masked grid, 30 arc-seconds
const BOX = { c0: Math.floor((-75.4 - X0) * PER), r0: Math.floor((Y0 - 45.0) * PER), w: 372, h: 372 }; // 41.9-45.0 N, 75.4-72.3 W
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const snodasUrl = d => `https://noaadata.apps.nsidc.org/NOAA/G02158/masked/${d.slice(0, 4)}/${d.slice(5, 7)}_${MON[+d.slice(5, 7) - 1]}/SNODAS_${d.replace(/-/g, "")}.tar`;

// Pull the snow-depth layer (product 1036, mm) out of a day's tar and crop it to our region.
export function cropFromTar(tar) {
  for (let o = 0; o < tar.length - 512;) {
    const name = tar.toString("latin1", o, o + 100).replace(/\0.*$/s, ""); if (!name) break;
    const size = parseInt(tar.toString("latin1", o + 124, o + 136), 8);
    if (/ssmv11036tS__T0001.*\.dat\.gz$/.test(name)) {
      const g = gunzipSync(tar.subarray(o + 512, o + 512 + size)), out = new Int16Array(BOX.w * BOX.h);
      if (g.length !== COLS * 3351 * 2) throw new Error("SNODAS grid changed size");
      for (let r = 0; r < BOX.h; r++) for (let c = 0; c < BOX.w; c++) out[r * BOX.w + c] = g.readInt16BE(((BOX.r0 + r) * COLS + BOX.c0 + c) * 2);
      return out;
    }
    o += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error("no snow-depth layer in the SNODAS file");
}
// Depth in inches at a point, or null off the grid / no data.
export function depthAt(crop, lat, lon) {
  const c = Math.round((lon - X0) * PER) - BOX.c0, r = Math.round((Y0 - lat) * PER) - BOX.r0;
  if (!crop || c < 0 || r < 0 || c >= BOX.w || r >= BOX.h) return null;
  const v = crop[r * BOX.w + c]; return v < 0 ? null : v / 25.4;
}

export function parseObservers(json) {
  return (json.features || []).filter(f => f.properties?.snowd != null && f.geometry).map(f => ({
    id: f.properties.id, name: tidy(f.properties.name), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], date: f.properties.date, depth: f.properties.snowd < 0.05 ? 0 : f.properties.snowd }));
}
const tidy = n => (n === n.toUpperCase() ? n.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()) : n).replace(/ (\d+(\.\d+)?) ([NSEW]{1,3})$/, " ($1 mi $3)");

// ADK's High Peaks conditions report: trailhead snow at the Loj, dated by the page's last edit.
export function parseHpic(html) {
  const t = html.replace(/<[^>]+>/g, " ").replace(/&#8243;|&Prime;|&quot;|&#8221;|”|″/g, '"').replace(/\s+/g, " ");
  const m = t.match(/(\d+(?:\.\d+)?)\s*"\s*Trailhead Snow/i), d = html.match(/modified_time" content="(\d{4}-\d\d-\d\d)/);
  if (!m || !d) throw new Error("no trailhead snow reading on ADK's report");
  return { id: "HPIC", name: "ADK's trailhead report at the Loj", lat: 44.1829, lon: -73.9627, date: d[1], depth: Number(m[1]) };
}

export const km = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos(a.lat * Math.PI / 180));
// How much to scale the grid at a point: nearby observed/grid ratios, weighted by distance, leaning on the regional average.
export function correction(p, obs, { radius = 50, prior = 0.005, lo = 0.5, hi = 1.8, cap = 1.5 } = {}) {
  // A bare reading where the grid shows snow counts too: it's the best evidence the grid is high.
  const use = obs.filter(o => o !== p && o.grid >= 1 && (o.depth >= 2 || o.grid >= 2));
  if (!use.length) return 1;
  const region = Math.min(1.8, Math.max(1, use.reduce((s, o) => s + o.depth, 0) / use.reduce((s, o) => s + o.grid, 0)));
  let n = prior * Math.log(region), w = prior, closest = Infinity;
  for (const o of use) { const d = km(p, o); if (d > radius) continue; closest = Math.min(closest, d); const k = 1 / (d * d + 100); n += k * Math.log(Math.min(hi, Math.max(lo, o.depth / o.grid))); w += k; }
  return Math.min(closest > 25 ? 1.15 : cap, Math.exp(n / w));   // capped: a few valley readings shouldn't inflate a summit miles away
}

export function spotDepths(locations, grids, observers, today) {
  const dates = Object.keys(grids).sort(), date = dates.filter(d => d <= today).at(-1);
  if (!date || (Date.parse(today) - Date.parse(date)) / 864e5 > 2) return null;
  // Latest reading per observer, matched to the grid from the same day.
  const latest = {}; for (const o of observers) if (o.date <= today && (!latest[o.id] || o.date > latest[o.id].date)) latest[o.id] = o;
  const obs = Object.values(latest).map(o => ({ ...o, grid: depthAt(grids[o.date], o.lat, o.lon) })).filter(o => o.grid != null);
  const out = {};
  for (const l of locations) {
    const g = depthAt(grids[date], l.lat, l.lon); if (g == null) continue;
    const k = correction(l, obs), back = n => depthAt(grids[addDays(date, -n)], l.lat, l.lon);
    const rise = n => { const b = back(n); return b == null ? null : Math.max(0, Math.round((g - b) * k * 10) / 10); };
    const near = Object.values(latest).filter(o => (Date.parse(today) - Date.parse(o.date)) / 864e5 <= 4).map(o => ({ name: o.name, depth: o.depth, date: o.date, mi: Math.round(km(l, o) / 1.609) })).filter(o => o.mi <= 20).sort((a, b) => a.mi - b.mi).slice(0, 3);
    out[l.id] = { depth: Math.round(g * k * 10) / 10, raw: Math.round(g * 10) / 10, k: Math.round(k * 100) / 100, date, rise3: rise(3), rise2: rise(2), near };
  }
  return { date, observers: obs.length, checked: obs.length >= 10, spots: out };
}

const pack = a => gzipSync(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).toString("base64");
const unpack = s => { const b = gunzipSync(Buffer.from(s, "base64")); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };

// Grids are kept in the cache by date (each is downloaded once); observers are refreshed every 3 hours.
export async function fetchSnow(locations, { today, stake = null, path, now = Date.now(), issues = [] }) {
  let c = { grids: {}, obs: [], obsAt: 0, tried: {} };
  try { c = { ...c, ...JSON.parse(await readFile(path, "utf8")) }; } catch { /* first run */ }
  if (now - c.obsAt > 3 * 36e5) {
    const urls = ["NY_COOP", "NY_COCORAHS", "VT_COOP", "VT_COCORAHS", "MA_COOP", "MA_COCORAHS"].flatMap(n => [addDays(today, -1), today].map(d => `https://mesonet.agron.iastate.edu/api/1/daily.geojson?date=${d}&network=${n}`));
    const got = []; let err;
    for (const u of urls) { try { got.push(...parseObservers(await get(u, { timeoutMs: 15000, retries: 0 }))); } catch (e) { err = e.message; if (!got.length && u === urls[3]) break; } }   // one network short is fine; four misses in a row means it's down
    if (got.length) { c.obs = got; c.obsAt = now; } else issues.push(`Snow observers didn't load (${err}). ${c.obs.length ? "Using the last readings." : "Depths are NOAA's grid alone."}`);
    try { c.hpic = parseHpic(await get("https://adk.org/explore/high-peaks-conditions-report/", { type: "html" })); } catch { /* keep the last one */ }
  }
  const extra = [c.hpic, stake && { id: "COLDEN", name: "DEC's Lake Colden stake", lat: 44.122, lon: -73.985, date: stake.date, depth: stake.depth }].filter(Boolean);
  const oldest = addDays(today, -7), want = new Set([today, addDays(today, -1), addDays(today, -2), addDays(today, -3), addDays(today, -4), ...extra.map(o => o.date)].filter(d => d >= oldest && d <= today));
  for (const d of want) {
    if (c.grids[d] || now - (c.tried[d] || 0) < 36e5) continue;
    try { const r = await fetch(snodasUrl(d), { signal: AbortSignal.timeout(90000), headers: { "user-agent": agent() } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); c.grids[d] = pack(cropFromTar(Buffer.from(await r.arrayBuffer()))); }
    catch (e) { c.tried[d] = now; if (d !== today) issues.push(`NOAA snow grid for ${d}: ${e.message}`); }
  }
  for (const d of Object.keys(c.grids)) if (d < oldest) delete c.grids[d];
  for (const d of Object.keys(c.tried)) if (d < oldest) delete c.tried[d];
  await mkdir(new URL(".", path), { recursive: true }); await writeFile(path, JSON.stringify(c));
  const res = spotDepths(locations, Object.fromEntries(Object.entries(c.grids).map(([d, s]) => [d, unpack(s)])), [...c.obs, ...extra], today);
  if (!res) issues.push("NOAA's snow grid is unavailable, so snow depths fall back to the weather model.");
  return res;
}
