// DEC's avalanche center (DECAF, new for winter 2026-27) through avalanche.org's public API, center NYSAC.
// It's a pilot: it posts "general information" with no rating until there's enough snow, so a rating counts
// only while it's a real forecast that hasn't expired.
import { get } from "../http.js";

export const DECAF_PAGE = "https://nysac.avy-fx.org/forecasts/avalanche";
const API = "https://api.avalanche.org/v2/public";
const strip = s => String(s || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&rsquo;/g, "'").replace(/&ndash;/g, "–").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const rating = v => (Number.isInteger(v) && v >= 1 && v <= 5 ? v : null);
const whole = (t, max) => { let out = ""; for (const p of t.match(/[^.!?]+[.!?]+\s*/g) || [t]) { if ((out + p).length > max) break; out += p; } return (out || t.slice(0, max)).trim(); };

export function parseDecaf(p, zone, warning = null, now = new Date()) {
  const live = p?.expires_time && new Date(p.expires_time) > now, W = warning?.published_time && (!warning.expires_time || new Date(warning.expires_time) > now);
  const day = k => (p?.danger || []).find(d => d.valid_day === k), cur = live && p.product_type === "forecast" ? day("current") || p.danger?.[0] || {} : {};
  const tm = live && p.product_type === "forecast" ? day("tomorrow") : null, R = d => d ? { atl: rating(d.upper), ntl: rating(d.middle), btl: rating(d.lower) } : null;
  let r = R(cur);
  if (W) r = { atl: Math.max(4, r.atl ?? 0), ntl: Math.max(4, r.ntl ?? 0), btl: r.btl };
  const rated = !!(r.atl || r.ntl || r.btl);
  return { rated, ...r, tomorrow: tm && (tm.upper > 0 || tm.middle > 0 || tm.lower > 0) ? R(tm) : null, current: !!live, issued: p?.published_time || null, expires: p?.expires_time || null, warning: !!W,
    zone: zone?.properties?.name || "Adirondack Park", polygon: (zone?.geometry?.type === "MultiPolygon" ? zone.geometry.coordinates.flat() : zone?.geometry?.coordinates) || [],
    link: DECAF_PAGE, bottomLine: live ? whole(strip(p.bottom_line), 500) : "",
    problems: live ? (p.forecast_avalanche_problems || []).map(x => ({ name: x.name, where: (x.location || []).join(", "), detail: whole(strip(x.discussion), 500) })) : [] };
}

export function inZone(loc, polygon) {
  const ring = polygon?.[0]; if (!ring) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > loc.lat) !== (yj > loc.lat) && loc.lon < (xj - xi) * (loc.lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export async function fetchDecaf() {
  const layer = await get(`${API}/products/map-layer/NYSAC`), zone = layer.features?.[0];
  if (!zone) throw new Error("no zone listed");
  const p = await get(`${API}/product?type=forecast&center_id=NYSAC&zone_id=${zone.id}`);
  const w = await get(`${API}/product?type=warning&center_id=NYSAC&zone_id=${zone.id}`).catch(() => null);
  return parseDecaf(p, zone, w);
}
