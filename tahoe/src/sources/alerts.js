// National Weather Service alerts, updated by the minute. Each spot's forecast zone and county are in config (zones).
import { get } from "../http.js";
// stop = a NO for tours; note = shown as a flag. River floods and the like are left out: they're county-wide and rarely about skiing.
const KIND = { "Avalanche Warning": "stop", "Blizzard Warning": "stop", "Ice Storm Warning": "stop", "High Wind Warning": "stop", "Extreme Cold Warning": "stop",
  "Avalanche Watch": "note", "Winter Storm Warning": "note", "Winter Storm Watch": "note", "Lake Effect Snow Warning": "note", "Winter Weather Advisory": "note", "Wind Advisory": "note", "High Wind Watch": "note", "Extreme Cold Watch": "note", "Cold Weather Advisory": "note", "Snow Squall Warning": "note" };

export function parseAlerts(json) {
  return (json.features || []).map(f => f.properties).filter(p => KIND[p?.event] && p.status !== "Test" && p.messageType !== "Cancel")
    .map(p => ({ event: p.event, kind: KIND[p.event], from: p.onset || p.effective || p.sent, to: p.ends || p.expires, zones: p.geocode?.UGC || [], headline: p.headline || p.event }));
}
// Alerts touching this spot during ski hours (8 am to 4 pm) on a given local date.
export function alertsFor(loc, alerts, date, tz = "-05:00") {
  const a = Date.parse(`${date}T08:00:00${tz}`), b = Date.parse(`${date}T16:00:00${tz}`), seen = new Set();
  return (alerts || []).filter(x => x.zones.some(z => (loc.zones || []).includes(z)) && Date.parse(x.from) < b && Date.parse(x.to) > a && !seen.has(x.event) && seen.add(x.event));
}
export const fetchAlerts = async states => parseAlerts(await get(`https://api.weather.gov/alerts/active?area=${states}`, { timeoutMs: 30000 }));
