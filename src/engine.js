// The verdict engine: raw data for one location -> YES/NO, surface call, flags and a rule trace,
// for today and (from forecast data) tomorrow. Pure function, no I/O.
import { bands } from "./bands.js";
import { noticesFor, ageDays } from "./sources/dec.js";
import { alertsFor } from "./sources/alerts.js";
const routeKey = r => (String(r).match(/\d+/) || [""])[0];  // "I-80" -> "80"

export const RULES = {
  resortMinBase: 14, tourMinBase: 20,       // in (a location's minBase overrides tourMinBase)
  atlElev: 8500, ntlElev: 7500,             // ft: a summit at or above atlElev counts as above treeline
  powder72: 8, powderMaxHi: 34,             // in / °F at the core elevation
  windGust: 45, exposedElev: 8500,          // gust that wrecks exposed snow; summit elevation counted as exposed
  dustMin: 1, dustMax: 6, thawHi: 40,
  snowLevelBelowFreeze: 1000,               // ft: snow level ≈ freezing level minus this
  minLifts: 2, minTerrainPct: 10,
  coverProvenPct: 20,                       // no base report: this share of trails open stands in for one
  decMaxAgeDays: 9,                         // DEC posts weekly; older wording stops driving the verdict
  stormLoad: 12, windLoad: 6, windLoadGust: 45, thawRain: 0.2, thawTop: 42,  // avalanche red flags: in/72 h, in + mph, in of rain, °F up top
  vetoDanger: 4,                            // High+ at the tour's top band
  noAvyText: "SAC hasn't started daily ratings, or the forecast didn't load.",
  resortUpperHoldGust: 50,                  // mph summit gust in ski hours -> upper lifts likely on hold (flag)
  resortWindNo: 60,                         // mph mid-mountain gust in ski hours -> NO
  tourExposedGust: 40,                      // mph summit gust in ski hours -> NO if skin track exposed, flag if sheltered
  tourCoreGustNo: 55,                       // mph gust at core elevation -> NO regardless
  obsRadiusKm: 10, obsVetoHours: 48,        // recent avalanche within radius + Considerable+ -> NO
  stationScaleCap: 1.6                      // max upscale of a low SNOTEL station's depth
};
export const DNAME = ["", "Low", "Moderate", "Considerable", "High", "Extreme"];
export const ASPECTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

const sum = a => a.reduce((s, x) => s + (x || 0), 0);
const r1 = x => Math.round(x * 10) / 10;
const clamp01 = x => Math.max(0, Math.min(1, x));
const ft = x => `${Math.round(x / 100) * 100}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const slice = (a, i, j) => (a || []).slice(Math.max(0, i), Math.max(0, j));
const orog = e => 1 + 0.08 * (e - 7000) / 1000;

export function vectorMeanDir(dirs, weights) {
  let x = 0, y = 0;
  dirs.forEach((d, i) => { if (d == null) return; const w = weights?.[i] ?? 1, rad = d * Math.PI / 180; x += w * Math.sin(rad); y += w * Math.cos(rad); });
  if (!x && !y) return null;
  return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
}
export const cardinal = d => d == null ? null : ASPECTS[Math.round(d / 45) % 8];
// Wind FROM `dir` loads the downwind (lee) aspects and scours the windward ones.
export function aspectsFor(dir) {
  if (dir == null) return { loaded: [], scoured: [] };
  const near = (c, t) => Math.min(Math.abs(c - t), 360 - Math.abs(c - t)) <= 67.5;
  const lee = (dir + 180) % 360;
  return { loaded: ASPECTS.filter((_, i) => near(i * 45, lee)), scoured: ASPECTS.filter((_, i) => near(i * 45, dir)) };
}
const kmBetween = (a, b, c, d) => { const R = 6371, t = Math.PI / 180, x = (d - b) * t * Math.cos((a + c) / 2 * t), y = (c - a) * t; return Math.sqrt(x * x + y * y) * R; };

function snowLine(hrs, i0, i1, B, R) {
  const p = slice(hrs.precip, i0, i1), fz = slice(hrs.freezeFt, i0, i1);
  let w = 0, acc = 0, max = null;
  p.forEach((v, k) => { if (v > 0.01 && fz[k] != null) { const sl = fz[k] - R.snowLevelBelowFreeze; w += v; acc += v * sl; max = max == null ? sl : Math.max(max, sl); } });
  if (!w) return null;
  const avg = acc / w;
  // Rain line: highest elevation where at least 25% of the storm fell as rain.
  const pairs = [];
  p.forEach((v, k) => { if (v > 0.01 && fz[k] != null) pairs.push([fz[k] - R.snowLevelBelowFreeze, v]); });
  pairs.sort((a, b) => b[0] - a[0]);
  let c = 0, line = pairs[pairs.length - 1][0];
  for (const [e, v] of pairs) { c += v; if (c >= 0.25 * w) { line = e; break; } }
  const rainFrac = e => pairs.reduce((s, [sl, v]) => s + (sl > e ? v : 0), 0) / w;
  const hit = line >= B.core ? "most" : line > B.coreLo ? "lower" : line > B.bottom ? "bottom" : "none";
  return {
    line: Math.max(0, Math.round(line)), avg: Math.max(0, Math.round(avg)), max: Math.max(0, Math.round(max)), hit, precip: r1(w),
    pctAbove: Math.round(100 * clamp01((B.top - Math.max(line, B.bottom)) / (B.top - B.bottom))),
    rainAt: { bottom: Math.round(100 * rainFrac(B.bottom)), core: Math.round(100 * rainFrac(B.core)), top: Math.round(100 * rainFrac(B.top)) }
  };
}

// Latest run of precip hours (gaps under 12 h count as one storm) inside [i0, i1).
function lastStorm(hrs, i0, i1) {
  const p = hrs.precip || [];
  let end = -1;
  for (let i = Math.min(i1, p.length) - 1; i >= i0; i--) if (p[i] > 0.01) { end = i; break; }
  if (end < 0) return null;
  let start = end, gap = 0;
  for (let i = end - 1; i >= i0; i--) { if (p[i] > 0.01) { start = i; gap = 0; } else if (++gap >= 12) break; }
  return { i0: start, i1: end + 1 };
}

function windFor(hrs, dayIdx) {
  const i0 = dayIdx * 24 + 9, i1 = dayIdx * 24 + 16;
  const g = slice(hrs.gust, i0, i1), s = slice(hrs.speed, i0, i1), d = slice(hrs.dir, i0, i1);
  const dir = vectorMeanDir(d, s);
  return { gust: g.length ? Math.round(Math.max(...g)) : 0, speed: s.length ? Math.round(sum(s) / s.length) : 0, dir: dir == null ? null : Math.round(dir), from: cardinal(dir) };
}

/**
 * @param loc  config entry
 * @param wx   { core: {days, hours}, top: {days, hours} } from openmeteo.parse
 * @param o    { today, station:{depth,elev,date,triplet}, avy, lifts, manual, roads, obs }
 */
export function evaluate(loc, wx, o = {}) {
  const today = o.today ?? 6;
  o = { ...o, today, decToday: wx.core.days[today].date };
  const now = verdict(loc, wx, today, o, true);
  // Later days. Avalanche: the center's own outlook for tomorrow, else today's rating. Past that nobody has issued
  // one, so the weather check runs instead. Lifts: a hill shut today by a storm isn't assumed shut tomorrow.
  const L0 = o.lifts, reopen = L0 && !L0.next && L0.liftsOpen === 0 && L0.liftsTotal > 0 && !L0.notOpenYet && L0.manualOpen == null ? { ...L0, liftsOpen: null, terrainPct: null, assume: true } : null;
  const later = { ...o, avy: o.avy?.tomorrow || o.avy, lifts: L0?.next || reopen || L0, roads: null, obs: null };
  const tmr = wx.core.days.length > today + 1 ? verdict(loc, wx, today + 1, later, false) : null;
  const day3 = wx.core.days.length > today + 2 ? verdict(loc, wx, today + 2, { ...later, avy: null, unrated: !!o.avy }, false) : null;
  const days = [now, tmr, day3].filter(Boolean).map((v, i) => ({ date: wx.core.days[today + i].date, ...v, hours: hourStrip(wx, today + i) }));
  for (const d of days) d.score = score(loc, d);
  return { ...now, days, tomorrow: tmr && { yes: tmr.yes, why: tmr.why, surface: tmr.surface, snow: tmr.s24, overnight: tmr.overnight, wind: tmr.wind, snowLine: tmr.snowLine, date: wx.core.days[today + 1].date } };
}

// What DEC's weekly notice means for this tour.
function decCheck(loc, dec, today, R, rated) {
  const out = [];
  if (!dec) {
    if (loc.avyTerrain && !rated) out.push({ s: "bad", t: "DEC notice didn't load", d: "This tour is in avalanche terrain, so it can't be a YES without checking for a DEC warning.", w: "DEC notice unavailable" });
    else out.push({ s: "note", t: "DEC notice didn't load", d: "Check DEC's backcountry page before you go." });
    return out;
  }
  const fresh = ageDays(dec.date, today) <= R.decMaxAgeDays, { level, text } = dec.avalanche, when = `DEC, ${dec.date}`;
  const { notices, closed } = noticesFor(loc, dec);
  if (closed) out.push({ s: "bad", t: "Trail closed", d: `${closed} (${when})`, w: "Trail closed", flag: "Trail closed", kind: "road" });
  if (loc.dec === "highpeaks") {
    if (rated) { /* the avalanche center's own rating is newer than the weekly notice */ }
    else if (level && fresh) {
      out.rated = true;
      const d = `"${text}" (${when})`, t = `Avalanche danger ${DNAME[level]} in the High Peaks`, flag = level >= 3 ? `${DNAME[level]} avy danger` : null;
      if (level >= R.vetoDanger && loc.avyTerrain) out.push({ s: "bad", t, d, w: `${DNAME[level]} avy danger`, flag });
      else out.push({ s: level >= 3 ? "note" : "ok", t, d, flag });
    } else if (loc.avyTerrain && !fresh) out.push({ s: "bad", t: "DEC notice is out of date", d: `The last update is from ${dec.date}, and this tour is in avalanche terrain.`, w: "DEC notice out of date" });
  }
  // The advisory stops High Peaks and other remote tours; easy-access trails carry it as a flag.
  if (dec.advisory && fresh) out.push({ s: loc.dec === "highpeaks" || loc.remote ? "bad" : "note", t: "DEC says consider staying out", d: `${dec.advisory} Check that the trailhead is plowed. (${when})`, w: "DEC: stay out for now", flag: "DEC hazard notice" });
  for (const n of notices) if (n !== closed) out.push({ s: "note", t: "DEC trail notice", d: `${n} (${when})` });
  return out;
}

// Conditions through the ski day, every two hours: core temperature, summit gusts, snow falling in the two hours.
function hourStrip(wx, di) {
  const c = wx.core.hours, t = wx.top.hours;
  return [7, 9, 11, 13, 15, 17].map(h => { const i = di * 24 + h; return { h, temp: c.temp?.[i] == null ? null : Math.round(c.temp[i]), gust: t.gust?.[i] == null ? null : Math.round(t.gust[i]), snow: r1(sum(slice(c.snow, i, i + 2))), rain: sum(slice(c.rain, i, i + 2)) > 0.02 }; });
}

// Ranks the YES spots for "best bets". New snow counts most, then the surface, terrain open and cover; wind and warnings cost.
const SURFACE_POINTS = { "Powder": 26, "Settled powder": 14, "Corn cycle": 14, "Packed powder": 12, "Wind-affected": 6, "Packed groomers": 4 };
export function score(loc, d) {
  if (!d.yes) return 0;
  let s = 20 + Math.min(24, d.overnight * 2) + Math.min(24, d.s72) + (SURFACE_POINTS[d.surface] ?? 0) + Math.min(10, d.depth / 6);
  if (d.lifts?.terrainPct != null) s += d.lifts.terrainPct / 6;
  s -= Math.max(0, d.wind.top.gust - 30) * 0.6;
  if (d.shaky) s -= 18;
  for (const f of d.flags) s -= f.kind === "avy" ? 18 : f.kind === "nws" || f.kind === "lifts" ? 6 : f.kind === "road" ? 4 : 0;
  return Math.max(1, Math.round(s));
}

// Does a closure sit on the stretch of road this spot needs? loc.roadSpan = { "SR-89": { lat: [south, north] } }.
const overlaps = (a, b) => a[0] <= b[1] && b[0] <= a[1];
export function closureBlocks(loc, route, s) {
  const need = loc.roadSpan?.[route];
  if (!need || !s.spans?.length) return true;
  return s.spans.some(x => (!need.lat || overlaps(x.lat, need.lat)) && (!need.lon || overlaps(x.lon, need.lon)));
}

function verdict(loc, wx, di, o, live) {
  const R = { ...RULES, ...(o.rules || {}) }, B = bands(loc);
  const cd = wx.core.days, td = wx.top.days, ch = wx.core.hours, th = wx.top.hours;
  const win = cd.slice(0, di + 1), last3 = win.slice(-3), tLast3 = td.slice(Math.max(0, di - 2), di + 1);
  const day = cd[di];

  const s24 = day.snow, m72 = sum(last3.map(d => d.snow)),
    // The measured snowpack can grow by more than the weather model said fell. Settled depth gained is a floor on new snow.
    // Tours only: resorts pack and groom theirs out.
    gain = loc.kind !== "tour" ? 0 : live ? o.station?.rise3 ?? 0 : o.station?.rise2 != null ? o.station.rise2 + s24 : 0, s72 = Math.max(m72, gain), measured72 = gain > m72 + 1, s7 = Math.max(s72, sum(win.slice(-7).map(d => d.snow)));
  const s72Top = sum(tLast3.map(d => d.snow));
  const overnight = sum(slice(ch.snow, (di - 1) * 24 + 16, di * 24 + 8));
  const skiHoursSnow = sum(slice(ch.snow, di * 24 + 9, di * 24 + 16));
  const fc = sum(cd.slice(di + 1, di + 6).map(d => d.snow));
  const maxHi72 = Math.max(...last3.map(d => d.hi));
  const gust72Top = Math.max(...tLast3.map(d => d.gust));

  /* Snow line of the most recent storm in the last 7 days (the snow you'd actually be skiing) */
  const storm = lastStorm(ch, Math.max(0, (di - 6) * 24), di * 24 + 16);
  const sl = storm ? { ...snowLine(ch, storm.i0, storm.i1, B, R), from: ch.time[storm.i0], to: ch.time[storm.i1 - 1] } : null;
  const rain72 = storm ? sum(slice(ch.rain, storm.i0, storm.i1)) : 0;

  /* Wind: ski hours today, plus 72-h loading direction from the summit */
  const wind = { top: windFor(th, di), core: windFor(ch, di) };
  const lI0 = (di - 2) * 24, lI1 = di * 24 + 16;
  const ld = vectorMeanDir(slice(th.dir, lI0, lI1), slice(th.speed, lI0, lI1).map(s => (s > 15 ? s : 0)));
  wind.loadFrom = cardinal(ld); Object.assign(wind, aspectsFor(ld));

  /* Snow temperature -> density */
  const sh = slice(ch.snow, lI0, lI1), st = slice(ch.temp, lI0, lI1);
  let tw = 0, ta = 0; sh.forEach((v, k) => { if (v > 0.05 && st[k] != null) { tw += v; ta += v * st[k]; } });
  const snowTemp = tw ? ta / tw : null;
  const density = snowTemp == null ? null : snowTemp >= 29 ? R.denseName || "wet and dense" : snowTemp <= 22 ? "light and cold" : "at medium density";

  /* Base: station reading scaled to the core band; tomorrow adds forecast snow */
  let baseIn, baseSource;
  // DEC's stake is read weekly: carry it forward by the change in modeled depth since the reading.
  let st0 = o.station;
  const dec = o.dec && loc.dec ? o.dec : null;
  if (!st0 && loc.dec === "highpeaks" && dec?.stake) {
    const ri = cd.findIndex(d => d.date === dec.stake.date), now = ch.depthIn?.[Math.min(di, o.today ?? di) * 24 + 8], then = ri < 0 ? null : ch.depthIn?.[ri * 24 + 8];
    if (ri === di || (!live && ri === di - 1)) st0 = dec.stake;
    else if (now != null && then != null) st0 = { ...dec.stake, depth: Math.max(0, dec.stake.depth + now - then), adjusted: true };
  }
  if (st0?.grid && st0.date !== cd[o.today ?? di]?.date) {
    // This morning's NOAA grid isn't out yet: add what the model says has changed since the last one.
    const gi = cd.findIndex(d => d.date === st0.date), a = gi < 0 ? null : ch.depthIn?.[gi * 24 + 1], b = ch.depthIn?.[(o.today ?? di) * 24 + 8];
    if (a != null && b != null) st0 = { ...st0, depth: Math.max(0, st0.depth + b - a), adjusted: true };
  }
  if (st0?.depth != null) {
    const k = st0.elev ? Math.min(R.stationScaleCap, Math.max(1, orog(B.core) / orog(st0.elev))) : 1;
    baseIn = Math.round(st0.depth * k);
    const label = st0.label || `SNOTEL ${String(st0.triplet || "").split(":")[0]}`;
    baseSource = `${label}${st0.elev ? ` at ${ft(st0.elev)} ft, scaled to ${ft(B.core)} ft` : ""} (${st0.date}${st0.adjusted ? ", adjusted for snow and melt since" : ""})`;
  } else {
    // No station: Open-Meteo's modeled snow depth at the core band this morning, else a rough snowfall model.
    const md = ch.depthIn?.[di * 24 + 8];
    if (md != null) { baseIn = Math.round(md); baseSource = `modeled snow depth at ${ft(B.core)} ft (Open-Meteo; no station here)`; }
    else { baseIn = Math.round(0.62 * s7); baseSource = "modeled from 7-day snowfall (no station reading)"; }
  }
  // Resorts make snow; a station can't see that. Use the resort's own base report when it's higher.
  const rb = loc.kind === "resort" ? o.lifts?.reportedBase : null;
  if (rb != null && rb > baseIn) { baseIn = rb; baseSource = `${o.lifts.source} base report (includes snowmaking)`; }
  if (!live) baseIn += Math.round(0.62 * s24);
  // Some areas publish open trails but no base. A good share of trails open proves the snowmaking base is there.
  const L0 = o.lifts, coverProven = loc.kind === "resort" && rb == null && (L0?.liftsOpen ?? 0) > 0 && (L0?.terrainPct ?? 0) >= R.coverProvenPct;

  let lastSnow = -1; for (let i = win.length - 1; i >= 0; i--) if (win[i].snow >= 2) { lastSnow = i; break; }
  const daysSince = lastSnow < 0 ? 99 : win.length - 1 - lastSnow;
  const thawBefore = win.slice(0, -3).some(d => d.hi > R.thawHi) || win.some(d => d.rain > 0.1);

  /* ---- Surface (at the core band) ---- */
  let surface, surfWhy;
  const thin = Math.min(12, loc.minBase ?? 12);   // smooth roads and groomed trails ski on less
  const exposedTop = loc.top >= R.exposedElev;
  if (baseIn < thin && coverProven) { surface = "Packed groomers"; surfWhy = `Little natural snow, so expect groomed snowmaking runs. ${L0.terrainPct}% of trails are open.`; }
  else if (baseIn < thin) { surface = "Thin coverage"; surfWhy = `About ${baseIn}" on the ground where you'd ski. Rocks and logs are still the main event.`; }
  else if (sl?.hit === "most" && rain72 > 0.1) { surface = day.lo < 28 ? "Rain crust" : "Rain-soaked"; surfWhy = `Rain fell up to ~${ft(sl.line)} ft, above most of the skiing (${ft(B.coreLo)}–${ft(B.coreHi)} ft). ${day.lo < 28 ? "It has since refrozen hard." : "It hasn't refrozen."}`; }
  else if (day.lo > 32 || day.rain > 0.1) { surface = "Wet / mank"; surfWhy = day.rain > 0.1 ? "Rain in the skiing band today." : "No overnight refreeze. Expect heavy, sticky snow."; }
  else if (s72 >= R.powder72 && maxHi72 <= R.powderMaxHi) {
    const dens = density ? ` It fell ${density}.` : "";
    if (gust72Top >= R.windGust && exposedTop) { surface = "Wind-affected"; surfWhy = `${Math.round(s72)}" in 72 hours, but summit gusts hit ${Math.round(gust72Top)} mph${wind.loadFrom ? ` from the ${wind.loadFrom}` : ""}.${wind.loaded.length ? ` Soft and loaded on ${wind.loaded.join("–")}, scoured on ${wind.scoured.join("–")}.` : ""}${dens}`; }
    else { surface = "Powder"; surfWhy = `${Math.round(s72)}" in 72 hours and highs no warmer than ${Math.round(maxHi72)}°F.${dens}`; }
  }
  else if (s72 >= R.dustMin && s72 < R.dustMax && thawBefore) { surface = "Dust on crust"; surfWhy = `Only ${Math.round(s72)}" of new snow on top of a melt-freeze or rain crust.`; }
  else if (daysSince <= 6) { surface = loc.kind === "resort" ? "Packed powder" : "Settled powder"; surfWhy = `Last real snow ${daysSince} day${daysSince === 1 ? "" : "s"} ago and it has stayed cold.`; }
  else if (maxHi72 > R.thawHi && day.lo < 28) { surface = "Corn cycle"; surfWhy = "Hard overnight freeze with warm afternoons. Time it for the soften."; }
  else { surface = "Firm / refrozen"; surfWhy = "No new snow in a week and the surface has refrozen. Edges required."; }

  /* ---- Verdict ---- */
  const trace = [], flags = [], quals = [];
  let yes = true, why = null, shaky = false, dlWhy = null;
  const fail = (t, d, w) => { trace.push({ s: "bad", t, d }); if (yes) why = w; yes = false; };
  const flat = loc.nordic && loc.avyTerrain === false;   // a Nordic trail that never enters avalanche terrain
  const avyFail = (t, d, w) => { dlWhy = w; fail(t, d, w); };
  const note = (t, d) => trace.push({ s: "note", t, d });
  const ok = (t, d) => trace.push({ s: "ok", t, d });
  const band = loc.top >= R.atlElev ? "atl" : loc.top >= R.ntlElev ? "ntl" : "btl";
  const bandName = { atl: "above treeline", ntl: "near treeline", btl: "below treeline" }[band];

  // Roads (today only)
  if (live && o.roads) {
    const st = (loc.routes || []).map(r => ({ r, s: o.roads[routeKey(r)] })).filter(x => x.s);
    const closed = st.find(x => x.s.status === "CLOSED" && closureBlocks(loc, x.r, x.s));
    const elsewhere = st.filter(x => x.s.status === "CLOSED" && !closureBlocks(loc, x.r, x.s));
    for (const x of elsewhere) { x.elsewhere = true; note(`${x.r} is closed, but not on the way`, `${[x.s.spans[0].from, x.s.spans[0].to].filter((v, i, a) => v && a.indexOf(v) === i).join(" to ") || "Closed on another stretch"}. ${loc.roadSpan[x.r].via || "The approach avoids it."}`); if (x.s.chains) x.s = x.s.chains; }
    const chains = st.filter(x => /^R[1-3]$/.test(x.s.status)).sort((a, b) => b.s.status.localeCompare(a.s.status))[0];
    if (closed) { fail(`${closed.r} closed`, closed.s.where ? `Full closure near ${closed.s.where}.` : "Full closure on the approach.", `${closed.r} closed`); flags.push({ kind: "road", text: `${closed.r} closed` }); }
    else if (chains) { note(`Chain control ${chains.s.status} on ${chains.r}`, chains.s.where ? `Near ${chains.s.where}.` : "Carry chains."); flags.push({ kind: "road", text: `Chains on ${chains.r.replace(/^(I|US|SR|NV)-/, "")} (${chains.s.status})` }); }
    else if ((loc.routes || []).length) ok("No chain controls on the approach", (loc.routes || []).join(", "));
  }
  const tc = o.trailClosed || o.manual?.trailClosed;
  if (tc) { fail("Trail closed", typeof tc === "string" ? tc : "Marked closed in manual status.", "Trail closed"); flags.push({ kind: "road", text: "Trail closed" }); }
  if (live && o.manual?.roadClosed) { fail("Access road closed", o.manual.note || "Marked closed in manual status.", "Road closed"); flags.push({ kind: "road", text: "Road closed" }); }

  // National Weather Service alerts in effect during ski hours
  for (const a of alertsFor(loc, o.alerts, day.date, R.utcOffset)) {
    if (a.event.startsWith("Avalanche") && (loc.kind !== "tour" || flat)) continue;   // resorts control their own slopes, and flat trails have none
    if (a.kind === "stop" && (loc.kind === "tour" || loc.nordic)) fail(a.event, `${a.headline}.`, a.event); else note(a.event, `${a.headline}.`);
    flags.push({ kind: a.event.startsWith("Avalanche") ? "avy" : "nws", text: a.event, stop: a.kind === "stop" });
  }

  // Snow line of the latest storm vs. this spot's elevations
  if (sl) {
    const msg = `Rain line ~${ft(sl.line)} ft (snow level ranged up to ${ft(sl.max)}). Rain was ${sl.rainAt.bottom}% of the storm at the ${loc.kind === "resort" ? "base" : "trailhead"}, ${sl.rainAt.core}% mid-${loc.kind === "resort" ? "mountain" : "route"}, ${sl.rainAt.top}% on top.`;
    if (sl.hit === "most") { note("Rained on most of the skiing", msg); flags.push({ kind: "rain", text: `Rain to ${ft(sl.line)}′` }); }
    else if (sl.hit === "lower") { note("Rain on the lower mountain", msg); flags.push({ kind: "rain", text: `Rain below ${ft(sl.line)}′` }); quals.push(`Stay above ${ft(sl.line)} ft. It rained below that.`); }
    else if (sl.hit === "bottom") ok("Rain stayed below the skiing", `${msg} Expect a crust near the ${loc.kind === "resort" ? "base" : "trailhead"}.`);
    else ok("All snow, top to bottom", `It was cold enough to snow right down to the ${loc.kind === "resort" ? "base" : "trailhead"}.`);
  }

  if (loc.kind === "resort") {
    const L = o.lifts || {};
    if (L.groomersOnly && surface !== "Thin coverage") { surface = "Packed groomers"; surfWhy = "Only groomed runs are open, whatever the storm totals say."; }
    const open = L.manualOpen ?? (L.liftsOpen != null ? L.liftsOpen > 0 : null);
    if (loc.nordic && open !== false) {
      const T = L.trailsOpen ? `${L.trailsOpen}${L.trailsTotal ? ` of ${L.trailsTotal}` : ""} trails open` : "Open", km = L.kmGroomed ? ` ${L.kmGroomed} km groomed.` : "";
      if (open && L.assume && !live) { note("Closed at the last check", "This day assumes the trails reopen."); flags.push({ kind: "lifts", text: "If the trails reopen" }); }
      else if (open) ok(T, `Source: ${L.source}.${km}`);
      else { shaky = true; note("Trail report not checked", "The site can't read this center's report, so this goes by snow and weather alone."); if (!flags.some(f => f.stop)) flags.push({ kind: "lifts", text: "Check grooming first" }); quals.push("Check their grooming report before you drive. This call is on snow and weather alone."); }
    }
    else if (L.assume && !live) { note("Lifts weren't running at the last check", "This day assumes the hill reopens. Check the lift board."); flags.push({ kind: "lifts", text: "If the lifts reopen" }); }
    else if (L.pending) fail("Lifts not reported yet", "The lift board only shows overnight closures right now. It fills in around opening time.", "Too early to call");
    else if (open === false && L.liftsHold > 0) { fail(`${L.liftsHold} lift${L.liftsHold === 1 ? "" : "s"} on hold, none turning`, `Source: ${L.source || "unknown"}.`, "Lifts on hold"); }
    else if (open === false) fail(live ? "Not open" : "Not open (as of today)", `Source: ${L.source || "unknown"}.`, loc.nordic ? "Not open" : "Lifts not spinning");
    else if (open == null) fail("Lift status unknown", "Couldn't read lift status this run, so this can't be a YES. Check the resort site.", "Lift status unknown");
    else {
      const minL = loc.minLifts ?? R.minLifts;
      const enough = (L.liftsOpen ?? 0) >= minL || (L.terrainPct ?? 0) >= R.minTerrainPct || (L.manualOpen && L.liftsOpen == null);
      const lt = L.liftsTotal ? `${L.liftsOpen} of ${L.liftsTotal} lifts` : "Open";
      const tp = L.terrainPct != null ? `, ${L.terrainPct}% of terrain` : "";
      if (enough && L.unconfirmed) { note(`${lt}${tp}, ${L.unconfirmed === "scheduled" ? "scheduled today" : `as of ${L.unconfirmed}`}`, `Not confirmed for ${live ? "today" : "this day"}. Source: ${L.source}.`); if (live) { flags.push({ kind: "lifts", text: "Lifts not confirmed yet" }); quals.push("Check the lift board before you drive. This uses the last daytime reading."); } }
      else if (enough) ok(`${lt}${tp}`, `Source: ${L.source}.`); else fail(`${lt}${tp}`, `Needs ${minL}+ lifts or ${R.minTerrainPct}%+ of terrain.`, "Barely open");
    }
    const minB = loc.minBase ?? R.resortMinBase;
    if (baseIn < minB && coverProven) note("No base depth reported", `${L0.terrainPct}% of trails are open, so there's cover on them. Natural snow is about ${baseIn}".`);
    else if (baseIn >= minB) ok(`Base about ${baseIn}"`, `${minB}" or more needed. ${baseSource}.`);
    else fail(`Base about ${baseIn}"`, `${minB}" or more needed. ${baseSource}.`, `Base only ~${baseIn}"`);
    if (wind.core.gust >= R.resortWindNo && !loc.nordic) { fail(`Mid-mountain gusts ${wind.core.gust} mph`, "Most lifts go on wind hold at this speed.", "Wind holds likely"); flags.push({ kind: "wind", text: `Gusts ${wind.core.gust}` }); }
    else if (loc.nordic && wind.core.gust >= R.tourCoreGustNo) { fail(`Gusts ${wind.core.gust} mph on the trails`, "Expect falling branches and drifted-in tracks.", "Blowing hard"); flags.push({ kind: "wind", text: `Gusts ${wind.core.gust}` }); }
    else if (loc.nordic) ok(`Ski-hours gusts ${wind.top.gust} mph`, "Trails are mostly in the trees.");
    else if (wind.top.gust >= R.resortUpperHoldGust) { note(`Summit gusts ${wind.top.gust} mph${wind.top.from ? ` from the ${wind.top.from}` : ""}`, "Expect holds on the upper lifts."); flags.push({ kind: "wind", text: "Upper lifts on hold?" }); quals.push("Upper lifts will probably run on and off with the wind."); }
    else ok(`Ski-hours gusts ${wind.top.gust} mph up top`, "No wind holds expected.");
  } else {
    const need = loc.minBase ?? R.tourMinBase;
    if (baseIn >= need) ok(`Base about ${baseIn}"`, `${need}" or more needed. ${baseSource}.`);
    else fail(`Base about ${baseIn}"`, `${need}" or more needed. ${baseSource}.`, `Base only ~${baseIn}"`);
    // The grid says there's snow but nobody nearby has measured much. Could be elevation, could be the grid.
    if (baseIn >= need && o.station?.unchecked) { shaky = true; note("Snow depth is unchecked", "The observer reports didn't load, so this is NOAA's grid on its own."); }
    else if (baseIn >= need && o.station?.nearMax != null && o.station.nearMax < baseIn * 0.4) { shaky = true; note("Snow depth is unproven here", `The deepest reading nearby is ${Math.round(o.station.nearMax)}". Observers are mostly in the valleys, so a summit can hold more, but nobody has confirmed it.`); quals.push(`The snow depth is an estimate, and the nearest readings are only ${Math.round(o.station.nearMax)}". Have a backup.`); }
    const dl = o.avy?.[band] ?? null;
    const T = loc.dec ? decCheck(loc, dec, o.decToday || day.date, R, o.avy?.[band] != null) : null;
    if (T) for (const x of T) { if (x.s === "bad") fail(x.t, x.d, x.w); else trace.push({ s: x.s, t: x.t, d: x.d }); if (x.flag && !flags.some(f => f.text === x.flag)) flags.push({ kind: x.kind || "avy", text: x.flag }); }
    if (T?.rated) { /* DEC's own wording covers it */ }
    else if (o.unrated) note("No avalanche rating this far out", "The center only rates a day ahead. Read the forecast that morning.");
    else if (dl == null) note("No avalanche rating", loc.dec ? R.noAvyText : "No avalanche forecast covers this area. Steep, open slopes can still slide after big storms and in thaws.");
    else if (flat && dl >= 3) note(`Avalanche danger ${DNAME[dl]} ${bandName}`, "The trail itself stays out of avalanche terrain. Keep off the slopes above it.");
    else if (dl >= R.vetoDanger) avyFail(`Avalanche danger ${DNAME[dl]} ${bandName}`, "High or Extreme is an automatic no.", `${DNAME[dl]} avy danger`), flags.push({ kind: "avy", text: `${DNAME[dl]} avy danger` });
    else if (dl === 3) { note(`Avalanche danger Considerable ${bandName}`, "A go with limits: low-angle terrain, or test the snow before you commit."); flags.push({ kind: "avy", text: "Considerable avy danger" }); } else ok(`Avalanche danger ${DNAME[dl]} ${bandName}`, "Within normal touring tolerance.");
    // No current rating: check the weather for what makes slides run. Between DEC's weekly updates this is the only warning.
    if (dl == null && loc.avyTerrain !== false) {
      const top = td[di], s2 = o.station, load = Math.max(s72Top, live ? s2?.rise3 ?? 0 : (s2?.rise2 ?? 0) + (top?.snow || 0));
      const rainTop = sum(td.slice(Math.max(0, di - 1), di + 1).map(d => d.rain)), own = "This is the site's own weather check, not an avalanche forecast.";
      const red = load >= R.stormLoad ? [`About ${Math.round(load)}" of new snow in 3 days`, `Slides are most likely during and right after a load like that. ${own}`]
        : load >= R.windLoad && gust72Top >= R.windLoadGust ? [`${Math.round(load)}" of new snow and ${Math.round(gust72Top)} mph gusts`, `Wind builds slabs${wind.loaded.length ? ` on ${wind.loaded.join("–")} slopes` : " on lee slopes"}. ${own}`]
        : baseIn >= 12 && (rainTop >= R.thawRain || top?.hi >= R.thawTop) ? [rainTop >= R.thawRain ? "Rain on the snowpack up high" : `Thaw up high, ${Math.round(top.hi)}°F`, `Wet snow loses strength fast. ${own}`] : null;
      if (red) { fail(`Avalanche red flag: ${red[0]}`, red[1], "Avalanche red flag"); if (!flags.some(f => f.kind === "avy")) flags.push({ kind: "avy", text: "Avalanche red flag" }); }
      else ok("No avalanche red flags in the weather", `No big storm load, wind slab setup or thaw in the last 3 days. ${own}`);
    }
    if (!live && !o.avy?.fromTomorrow && (dl != null || T?.rated)) note("Avalanche rating is today's", "Tomorrow's forecast isn't out yet.");

    if (live && o.obs?.length) {
      const near = o.obs.map(x => ({ ...x, km: kmBetween(loc.lat, loc.lon, x.lat, x.lon), hrs: (new Date(day.date + "T12:00:00") - new Date(x.date + "T12:00:00")) / 3.6e6 }))
        .filter(x => x.km <= R.obsRadiusKm && x.hrs <= 72).sort((a, b) => a.hrs - b.hrs)[0];
      if (near) {
        const txt = `Avalanche reported ${near.km < 1 ? "here" : `${Math.round(near.km)} km away`} on ${near.date}${near.trigger ? ` (${near.trigger})` : ""}`;
        flags.push({ kind: "avy", text: "Recent avalanche nearby", link: near.link });
        if ((dl ?? 0) >= 3 && near.hrs <= R.obsVetoHours) fail(txt, "A slide nearby in the last 48 hours with Considerable danger is a no.", "Recent avalanche nearby");
        else note(txt, "Check the observation before you go.");
      }
    }

    const sheltered = loc.skinTrack === "sheltered";
    const wt = `${wind.top.gust} mph${wind.top.from ? ` from the ${wind.top.from}` : ""}`;
    if (wind.core.gust >= R.tourCoreGustNo) { fail(`Gusts ${wind.core.gust} mph even mid-route`, "No part of the tour will be pleasant.", "Blowing hard"); flags.push({ kind: "wind", text: `Gusts ${wind.core.gust}` }); }
    else if (wind.top.gust >= R.tourExposedGust && !sheltered) { fail(`Summit gusts ${wt}`, loc.nordic ? "This trail is out in the open." : "This skin track is exposed.", "Too windy up top"); flags.push({ kind: "wind", text: `Ridge gusts ${wind.top.gust}` }); }
    else if (wind.top.gust >= R.tourExposedGust) { note(`Summit gusts ${wt}`, loc.nordic ? "The trail is sheltered." : "The skin track is sheltered, but the top will be brutal."); flags.push({ kind: "wind", text: `Ridge gusts ${wind.top.gust}` }); if (!loc.nordic) quals.push("Skin up in the trees and skip the summit ridge."); }
    else ok(`Ski-hours gusts ${wt} up top`, loc.nordic ? "Fine for the trail." : sheltered ? "Sheltered skin track." : "Exposed skin track, but calm enough.");
  }

  const bad = ["Thin coverage", "Wet / mank", "Firm / refrozen", "Rain crust", "Rain-soaked"].includes(surface);
  if (bad) fail(`Surface: ${surface}`, surfWhy, surface); else ok(`Surface: ${surface}`, surfWhy);

  // Whatever else is wrong, avalanche danger is the reason that matters most on a tour. Say it first.
  if (!yes && loc.kind === "tour") { const a = trace.find(t => t.s === "bad" && /^Avalanche (danger|warning)/i.test(t.t)); if (a) why = dlWhy || a.t; }

  if (yes) {
    why = overnight >= 3 ? `${Math.round(overnight)}" overnight` : surface === "Powder" ? `${Math.round(s72)}" in 72 hrs, still soft` : surface === "Wind-affected" ? `${Math.round(s72)}" new, wind-hammered up top` : surface;
    const dl = o.avy?.[band];
    const decLevel = loc.dec === "highpeaks" && dl == null && dec && ageDays(dec.date, o.decToday || day.date) <= R.decMaxAgeDays ? dec.avalanche?.level : null;
    if (loc.kind === "tour" && (dl === 3 || decLevel === 3)) quals.unshift(loc.avyTerrain === false ? "Stay on the trail and off the slopes above it. Avalanche danger is Considerable." : `Keep it under 30°, or do a snow test on the hill before you commit. Danger is Considerable${dl === 3 ? ` ${bandName}` : ""}${wind.loaded.length ? `, likely worst on ${wind.loaded.join("–")}` : ""}. A clean test lowers the odds, not the stakes.`);
    if (loc.kind === "tour" && dl == null && decLevel !== 3 && loc.avyTerrain !== false) quals.unshift("Make your own stability call. There's no avalanche rating.");
    if (surface === "Wind-affected" && wind.loaded.length) quals.push(`Look for soft snow on ${wind.loaded.join("–")} aspects and in the trees.`);
    if (loc.kind === "resort" && !loc.nordic && baseIn < 20) quals.push("Early-season cover. Bring rock skis.");
    if (skiHoursSnow >= 2) quals.push(`Still snowing: ~${Math.round(skiHoursSnow)}" more during the day.`);
  }
  const qual = yes ? ["Go.", ...quals].join(" ")
    : why === "Lifts not spinning" ? "Check back when the lifts start."
    : why === "Not open" ? "Check back when they open."
    : why === "Too early to call" ? "Check again after 9 am, when the lift board fills in."
    : why === "Lifts on hold" ? "Watch the lift board. Holds can lift fast once the wind drops."
    : /^Base/.test(why) ? `Wait for the next storm. ${fc >= 4 ? `About ${Math.round(fc)}" is in the forecast.` : "Nothing big in the forecast."}`
    : /red flag/i.test(why) ? "Give the snow a few days to settle, and stick to low-angle terrain."
    : /avy danger|avalanche warning/i.test(why) ? "Stay off it, and out from under it, until the danger drops."
    : /stay out|DEC notice/i.test(why) ? "Skip it until DEC drops the notice."
    : /Warning$/.test(why) ? "Wait for the warning to end."
    : /closed/i.test(why) ? "The approach is closed. Pick another spot."
    : /wind|windy|blowing/i.test(why) ? "Wait for the wind to drop."
    : "Conditions don't justify the drive.";

  return {
    yes, why, qual, shaky, surface, surfWhy, trace, flags, band, bands: B,
    s24: r1(s24), s72: r1(s72), measured72, s72Top: r1(s72Top), s7: r1(s7), overnight: r1(overnight), fc5: r1(fc),
    depth: baseIn, depthSource: baseSource, gust72: Math.round(gust72Top),
    snowLine: sl, density, wind,
    series: {
      dates: cd.map(d => d.date), snow: cd.map(d => r1(d.snow)), rain: cd.map(d => d.rain > 0.1),
      hi: cd.map(d => Math.round(d.hi)), lo: cd.map(d => Math.round(d.lo)),
      gustTop: Array.from({ length: cd.length }, (_, k) => windFor(th, k).gust)
    },
    lifts: loc.kind === "resort" ? o.lifts || null : null
  };
}
