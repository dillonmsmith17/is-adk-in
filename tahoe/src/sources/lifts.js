// Lift and terrain status. Order of precedence per resort:
//   1. operator adapter: vail (embedded terrain feed), alterra (MtnPowder), site (Tahoe page parsers),
//      iskiny (regional snow reports), or one of regional.js (Ski Vermont, the Berkshires)
//   2. manual overrides in config/manual-status.json (always applied last)
import { get } from "../http.js";
import { RESORT_SOURCES } from "./resorts-tahoe.js";
import { fetchResortStatus } from "./resorts.js";
import { REGIONAL, fetchRegional } from "./regional.js";
import { fetchRoyalGorge, fetchDewey, parseVailNordic } from "./nordic.js";

/* ---------- Vail Resorts (Heavenly, Northstar, Kirkwood) ---------- */
// Vail's terrain-and-lift-status pages embed `FR.TerrainStatusFeed = {...}` twice: once with numeric
// statuses and once with words. Lifts sit under GroomingAreas[].Lifts (and again in a top-level Lifts list).
// Before a resort opens, Vail lists no lifts at all; that means "not open yet", not "unknown".
function objectAt(html, start) {
  let depth = 0, inStr = false, esc = false;
  for (let k = start; k < html.length; k++) {
    const c = html[k];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) { try { return JSON.parse(html.slice(start, k + 1)); } catch { return null; } }
  }
  return null;
}
export function extractAllAssignedJson(html, varName) {
  const out = [];
  for (let i = html.indexOf(varName); i >= 0; i = html.indexOf(varName, i + varName.length)) {
    const start = html.indexOf("{", i);
    if (start < 0) break;
    const o = objectAt(html, start);
    if (o) out.push(o);
  }
  return out;
}
export const extractAssignedJson = (html, varName) => extractAllAssignedJson(html, varName)[0] ?? null;

const VAIL_NUM = { 0: "closed", 1: "open", 2: "hold", 3: "scheduled" };
const vailStatus = s => typeof s === "number" ? (VAIL_NUM[s] || "closed")
  : /hold/i.test(s) ? "hold" : /sched|expect/i.test(s) ? "scheduled" : /^open/i.test(String(s ?? "")) ? "open" : "closed";
const NOT_SKIING = /summer|top of gondola|sightseeing|scenic|cross country|nordic/i;

export function parseVail(html) {
  const feeds = extractAllAssignedJson(html, "TerrainStatusFeed");
  if (!feeds.length) throw new Error("TerrainStatusFeed not found on page (blocked or layout changed)");
  const feed = feeds.find(f => /"Status":"/.test(JSON.stringify(f.Lifts || []))) || feeds[feeds.length - 1];
  if (feed.IsSuccessful === false) throw new Error(`terrain feed reported an error: ${feed.ErrorDetails || "no detail"}`);
  const areas = (feed.GroomingAreas || []).filter(a => !NOT_SKIING.test(a.Name || ""));
  const byId = new Map();
  for (const l of [...areas.flatMap(a => a.Lifts || []), ...(feed.Lifts || [])]) if (!NOT_SKIING.test(l.Mountain || "")) byId.set(l.Id ?? l.Name, l);
  const lifts = [...byId.values()];
  if (!lifts.length) return { liftsOpen: 0, liftsTotal: 0, lifts: {}, trailsOpen: null, trailsTotal: null, terrainPct: null, groomersOnly: null, notOpenYet: true, source: "Resort site (no lifts operating; not open for the season)" };
  const status = Object.fromEntries(lifts.map(l => [l.Name, vailStatus(l.Status)]));
  const v = Object.values(status);
  const liftsOpen = v.filter(x => x === "open").length;
  const trails = areas.flatMap(a => a.Trails || a.Runs || []);
  const openT = trails.filter(t => t.IsOpen === true);
  // Early season Vail often runs lifts without updating trail flags; don't report 0% terrain then.
  const trailsKnown = trails.length && !(liftsOpen > 0 && openT.length === 0);
  return {
    lifts: status, liftsOpen, liftsHold: v.filter(x => x === "hold").length, liftsTotal: lifts.length,
    trailsOpen: trailsKnown ? openT.length : null, trailsTotal: trailsKnown ? trails.length : null,
    terrainPct: trailsKnown ? Math.round(100 * openT.length / trails.length) : null,
    groomersOnly: trailsKnown && openT.length && openT.some(t => t.IsGroomed != null) ? openT.every(t => t.IsGroomed === true) : null,
    source: "Resort site"
  };
}

/* ---------- Alterra (Palisades Tahoe) via MtnPowder ---------- */
// Step 1: v4.mtnfeed.com/resorts/<slug>.json -> { bearerToken, resortIds }
// Step 2: mtnpowder.com/feed/v3.json?bearer_token=..&resortId[]=.. -> { Resorts: [{ Name, MountainAreas: [{ Name, Lifts, Trails }] }] }
// Both Palisades tiles share one fetch.
const alterraCache = new Map();
export function fetchAlterraFeed(slug) {
  if (!alterraCache.has(slug)) alterraCache.set(slug, (async () => {
    const meta = await get(`https://v4.mtnfeed.com/resorts/${slug}.json`);
    if (!meta?.bearerToken || !meta?.resortIds?.length) throw new Error("mtnfeed returned no token or resort ids");
    const q = new URLSearchParams({ bearer_token: meta.bearerToken });
    for (const id of meta.resortIds) q.append("resortId[]", id);
    return get(`https://mtnpowder.com/feed/v3.json?${q}`);
  })());
  return alterraCache.get(slug);
}

const LIFT_OPEN = new Set(["open", "open_ski_ride_school_only"]);
const LIFT_HOLD = /hold|delayed|^(wind|weather|lightning)_closure$/;
const TRAIL_OPEN = new Set(["open"]);
// Keep only the mountain areas listed for this tile (e.g. Alpine = Summit, Scott/Lakeview, Sherwood).
// With no list, use the whole resort.
export function alterraAreas(feed, names) {
  const resorts = feed?.Resorts || [];
  if (!resorts.length) throw new Error("MtnPowder feed has no Resorts");
  const all = resorts.flatMap(r => r.MountainAreas || []);
  if (!names?.length) return { areas: all, unmapped: [] };
  const want = new Set(names.map(n => n.toLowerCase()));
  const areas = all.filter(a => want.has(String(a.Name).toLowerCase()));
  if (!areas.length) throw new Error(`none of the configured areas are in the feed (feed has: ${all.map(a => a.Name).join(", ")})`);
  return { areas, unmapped: all.filter(a => (a.Lifts || []).length && !areas.includes(a)).map(a => a.Name) };
}

export function parseAlterra(feed, areaNames) {
  const { areas } = alterraAreas(feed, areaNames);
  const lifts = areas.flatMap(a => a.Lifts || []);
  const trails = areas.flatMap(a => a.Trails || []);
  if (!lifts.length) return { liftsOpen: null, liftsTotal: 0, terrainPct: null, groomersOnly: null, source: "MtnPowder (no lifts listed yet)" };
  const st = l => String(l.StatusEnglish || l.Status || "").toLowerCase();
  const openL = lifts.filter(l => LIFT_OPEN.has(st(l)));
  const holdL = lifts.filter(l => LIFT_HOLD.test(st(l)));
  const openT = trails.filter(t => TRAIL_OPEN.has(st(t)));
  const groomed = t => /^(yes|groomed|true)$/i.test(String(t.Grooming ?? ""));
  return {
    liftsOpen: openL.length, liftsHold: holdL.length, liftsTotal: lifts.length,
    trailsOpen: trails.length ? openT.length : null, trailsTotal: trails.length || null,
    terrainPct: trails.length ? Math.round(100 * openT.length / trails.length) : null,
    groomersOnly: openT.length ? openT.every(groomed) : null,
    lifts: Object.fromEntries(lifts.map(l => [l.Name, st(l) || "unknown"])),
    source: "Palisades Tahoe (MtnPowder)"
  };
}

export async function fetchSite(id) {
  const src = RESORT_SOURCES[id];
  if (!src) throw new Error(`no site parser for ${id}`);
  const bodies = await Promise.all(src.urls.map(u => get(u, { type: src.json ? "json" : "html", timeoutMs: 30000 })));
  return src.parse(bodies);
}

// Kirkwood and its Nordic center share a page, so fetch it once.
const vailPages = new Map();
const vailPage = url => { if (!vailPages.has(url)) vailPages.set(url, get(url, { type: "html" })); return vailPages.get(url); };

const ADAPTERS = {
  site: loc => fetchSite(loc.id),
  vail: async loc => parseVail(await vailPage(loc.statusUrl)),
  vailnordic: async loc => parseVailNordic(extractAllAssignedJson(await vailPage(loc.statusUrl), "TerrainStatusFeed")),
  royalgorge: fetchRoyalGorge, dewey: fetchDewey,
  snowonly: async () => ({ manualOpen: null, dayLevel: true, source: "snow and weather only" }),
  alterra: async loc => parseAlterra(await fetchAlterraFeed(loc.alterra.slug), loc.alterra.areas),
  iskiny: fetchResortStatus,
  ...Object.fromEntries(REGIONAL.map(k => [k, fetchRegional]))
};
// These report whether a hill is open that day, not lift by lift, so the hour doesn't matter.
const DAY_LEVEL = new Set(["iskiny", "skivermont", "jiminy", "royalgorge", "dewey"]);

/* ---------- Combine ---------- */
export function applyManual(status, manual) {
  if (!manual) return status;
  const s = { ...(status || {}) };
  for (const k of ["liftsOpen", "liftsTotal", "terrainPct", "groomersOnly", "reportedBase", "note"]) if (k in manual) s[k] = manual[k];
  if ("open" in manual) s.manualOpen = manual.open;
  if (Object.keys(manual).some(k => k !== "trailClosed" && k !== "roadClosed")) s.source = s.source ? `${s.source} + manual` : "Manual";
  return s;
}

export async function fetchLiftStatus(loc, manual) {
  if (loc.kind !== "resort") return null;
  const errors = [];
  let status = null;
  const adapter = ADAPTERS[loc.operator];
  if (!adapter) errors.push("no lift-status adapter yet; set it in config/manual-status.json");
  else try { status = await adapter(loc); } catch (e) { errors.push(e.message); }
  if (status && DAY_LEVEL.has(loc.operator)) status.dayLevel = true;
  status = applyManual(status, manual);
  if (errors.length) status = { ...(status || {}), errors };
  return status;
}

/* ---------- Opening hours ---------- */
// Lift boards read "closed" all night. Before opening and after last chair that says nothing about the day,
// so off-hours we use the last reading taken while lifts could be running, and say it isn't confirmed.
export const LIFT_HOURS = { from: 9.25, settled: 10, to: 15.75 };
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

// memo = { day: {date, status}, ran: {date, status} }: the last daytime reading, and the last one with lifts turning.
export function resolveLifts(status, memo = {}, { date, hour }) {
  const s = status && !status.errors ? status : null, m = { ...memo };
  if (!status) return { status: null, memo: m };
  if (s?.trailBoard) return { status: s.manualOpen || (hour >= LIFT_HOURS.settled && hour <= LIFT_HOURS.to) ? s : { ...s, manualOpen: null }, memo: m };
  const running = (s?.liftsOpen ?? 0) > 0, daytime = hour >= LIFT_HOURS.from && hour <= LIFT_HOURS.to;
  const slim = x => ({ ...x, lifts: undefined });
  const recent = (r, days) => r && r.date >= addDays(date, -days) ? r : null;
  const carry = (r, why) => ({ ...r.status, lifts: undefined, unconfirmed: r.date === date ? "earlier today" : r.date === addDays(date, -1) ? "yesterday" : `on ${r.date}`, reason: why });
  if (s && (s.dayLevel || s.manualOpen != null || s.notOpenYet)) return { status: s, memo: m };
  if (s && (running || (daytime && hour >= LIFT_HOURS.settled))) {
    if (daytime) { m.day = { date, status: slim(s) }; if (running) m.ran = m.day; }
    if (hour <= 17) return { status: withNext(s, recent(m.ran, 3), running), memo: m };
  }
  const sched = Object.values(s?.lifts || {}).filter(v => v === "scheduled").length;
  if (s && sched && hour < 12) return { status: { ...s, liftsOpen: sched, unconfirmed: "scheduled", reason: "scheduled" }, memo: m };
  const last = hour > 12 ? recent(m.day, 0) || recent(m.ran, 1) : recent(m.ran, 2);
  if (last) return { status: withNext(carry(last, s ? "hours" : "error"), recent(m.ran, 3), last.status.liftsOpen > 0), memo: m };
  if (!s) return { status, memo: m };
  return { status: { ...s, liftsOpen: null, pending: true }, memo: m };
}
// A hill that ran this week but is shut today (storm, wind) can still open tomorrow.
const withNext = (s, ran, running) => (!running && ran ? { ...s, next: { ...ran.status, lifts: undefined, unconfirmed: "earlier this week" } } : s);
