// Avalanche forecasts through avalanche.org's public API, for whichever center covers the region.
//   SAC   = Sierra Avalanche Center.
//   NYSAC = NYS DEC's avalanche center (DECAF, a 2026-27 pilot). It posts "general information" with no
//           rating until there's enough snow, so a rating counts only while it's a real, unexpired forecast.
// Forecasts expire around 4 am and the new one posts around 7. In that gap yesterday's outlook for today is
// the best rating there is, so it's used and labeled.
import { get } from "../http.js";

export const PAGES = { SAC: "https://www.sierraavalanchecenter.org/forecasts", NYSAC: "https://nysac.avy-fx.org/forecasts/avalanche" };
const API = "https://api.avalanche.org/v2/public";
const strip = s => String(s || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&rsquo;/g, "'").replace(/&ndash;/g, "–").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const rating = v => (Number.isInteger(v) && v >= 1 && v <= 5 ? v : null);
// Keep whole sentences up to `max` characters, so the text never stops mid-sentence.
export const wholeSentences = (t, max) => { if (t.length <= max) return t; let out = ""; for (const p of t.match(/[^.!?]+[.!?]+\s*/g) || [t]) { if ((out + p).length > max) break; out += p; } return (out || t.slice(0, max)).trim(); };

// ["north upper","northeast upper","east middle"] -> "N–NE–E · above treeline, near treeline"
function where(locs) {
  const ab = { north: "N", northeast: "NE", east: "E", southeast: "SE", south: "S", southwest: "SW", west: "W", northwest: "NW" }, band = { upper: "above treeline", middle: "near treeline", lower: "below treeline" };
  const A = new Set(), B = new Set();
  for (const l of locs || []) { const [x, y] = String(l).toLowerCase().split(" "); if (ab[x]) A.add(ab[x]); if (band[y]) B.add(band[y]); }
  const a = Object.values(ab).filter(x => A.has(x));
  return [a.length === 8 ? "All aspects" : a.join("–"), [...B].join(", ")].filter(Boolean).join(" · ");
}

export function parseForecast(p, zone, warning = null, now = new Date(), center = "SAC") {
  const exp = p?.expires_time ? new Date(p.expires_time) : null, live = exp && exp > now, gap = exp && !live && now - exp < 18 * 36e5;
  const W = warning?.published_time && (!warning.expires_time || new Date(warning.expires_time) > now);
  const isF = p?.product_type === "forecast" || (!p?.product_type && p?.danger?.length), day = k => (p?.danger || []).find(d => d.valid_day === k);
  const R = d => d && [d.upper, d.middle, d.lower].some(v => rating(v)) ? { atl: rating(d.upper), ntl: rating(d.middle), btl: rating(d.lower) } : null;
  let r = !isF ? null : live ? R(day("current") || p.danger?.[0]) : gap ? R(day("tomorrow")) : null;
  if (W) r = { atl: Math.max(4, r?.atl ?? 0), ntl: Math.max(4, r?.ntl ?? 0), btl: r?.btl ?? null };
  return { center, rated: !!r, atl: r?.atl ?? null, ntl: r?.ntl ?? null, btl: r?.btl ?? null, tomorrow: isF && live ? R(day("tomorrow")) : null, outlook: !!(r && gap && !W),
    current: !!live, published: p?.published_time || null, expires: p?.expires_time || null, warning: !!W,
    zone: zone?.properties?.name || p?.forecast_zone?.[0]?.name || "", polygon: (zone?.geometry?.type === "MultiPolygon" ? zone.geometry.coordinates.flat() : zone?.geometry?.coordinates) || [],
    link: PAGES[center] || zone?.properties?.link, bottomLine: live || gap ? wholeSentences(strip(p.bottom_line), 500) : "",
    problems: live || gap ? (p.forecast_avalanche_problems || []).map(x => ({ name: x.name, where: where(x.location), likelihood: x.likelihood || null, detail: wholeSentences(strip(x.discussion), 600) })) : [] };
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

export async function fetchCenter(center) {
  const layer = await get(`${API}/products/map-layer/${center}`), zone = layer.features?.[0];
  if (!zone) throw new Error("no forecast zone listed");
  const p = await get(`${API}/product?type=forecast&center_id=${center}&zone_id=${zone.id}`);
  const w = await get(`${API}/product?type=warning&center_id=${center}&zone_id=${zone.id}`).catch(() => null);
  return parseForecast(p, zone, w, new Date(), center);
}
