// Lift and terrain status for Adirondack resorts.
//   1. iSkiNY regional snow reports (resorts.js); Ski Vermont and Berkshires pages (regional.js)
//   2. manual overrides in config/manual-status.json (always applied last)
import { fetchResortStatus } from "./resorts.js";
import { REGIONAL, fetchRegional } from "./regional.js";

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
  if (loc.operator === "iskiny") {
    try { status = await fetchResortStatus(loc); } catch (e) { errors.push(`iskiny: ${e.message}`); }
  } else if (REGIONAL.includes(loc.operator)) {
    try { status = await fetchRegional(loc); } catch (e) { errors.push(e.message); }
  } else errors.push("no lift-status adapter yet; set it in config/manual-status.json");
  status = applyManual(status, manual);
  if (errors.length) status = { ...(status || {}), errors };
  return status;
}
