// Trail status for Nordic centers that publish something readable. Each parser returns { manualOpen, trailsOpen, ... }
// and throws when a page is old or no longer looks right. A failed read never counts as open: the call then goes by
// snow and weather alone and says so.
import { get } from "../http.js";

const text = s => String(s ?? "").replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;|&#8203;|\u00a0/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&#8217;|&rsquo;/g, "'").replace(/\s+/g, " ").trim();
const base = { liftsOpen: null, liftsTotal: null, trailsOpen: null, trailsTotal: null, terrainPct: null, groomersOnly: null, reportedBase: null, note: null };
const local = (tz, now) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
const age = (from, to) => (Date.parse(to) - Date.parse(from)) / 864e5;
const iso = (m, d, y) => `${String(y).length === 2 ? `20${y}` : y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/* Royal Gorge: donut charts for trails and groomed km, plus a written notice when it closes for weather. */
export function parseRoyalGorge(html, now = new Date()) {
  const today = local("America/Los_Angeles", now), t = text(html), donut = k => { const m = html.match(new RegExp(`chart_title[^>]*>\\s*${k}[\\s\\S]{0,900}?data-chart-max="([\\d.]+)"[\\s\\S]{0,120}?&quot;0&quot;:\\[&quot;0&quot;,&quot;([\\d.]+)`)); return m ? [Number(m[2]), Number(m[1])] : null; };
  const trails = donut("Trails Open"), km = donut("KM Groomed"), up = t.match(/Last Updated: (\d+)\/(\d+)\/(\d{4})/);
  if (!trails || !up) throw new Error("Royal Gorge's page layout changed");
  const date = iso(up[1], up[2], up[3]);
  if (age(date, today) > 2) throw new Error(`Royal Gorge's report is from ${date}`);
  const [, mo, da] = today.split("-").map(Number), line = t.match(/Royal Gorge (?:will be|is|will remain) closed[^.!]{0,90}/i)?.[0], dates = [...(line || "").matchAll(/(\d{1,2})\/(\d{1,2})/g)].map(m => `${+m[1]}/${+m[2]}`);
  const shut = !!line && (dates.length ? dates.includes(`${mo}/${da}`) : date === today), s = { ...base, trailsOpen: trails[0], trailsTotal: trails[1], kmGroomed: km?.[0] ?? null, source: `Royal Gorge, ${date}` };
  if (!shut) return { ...s, manualOpen: trails[0] > 0 };
  // A storm day closes the whole place; the trails that were open come back when it does.
  return { ...s, manualOpen: false, trailsOpen: 0, kmGroomed: null, note: "Royal Gorge is closed today", next: trails[0] > 0 ? { ...s, manualOpen: true, assume: true } : undefined };
}
export const fetchRoyalGorge = async () => parseRoyalGorge(await get("https://www.sugarbowl.com/royalgorge/conditions", { type: "html", timeoutMs: 30000 }));

/* Dewey Mountain: the crew's own note, "As of 12/31/26 ... Lower Mtn Groomers: Groomed and ready to go!" */
export function parseDewey(html, now = new Date()) {
  const t = text(html), m = t.match(/CURRENT TRAIL CONDITIONS\s+As of (\d+)\/(\d+)\/(\d{2,4})\s+(.{0,600}?)(?:~|Powered by|$)/i);
  if (!m) throw new Error("Dewey Mountain's trail note moved");
  const date = iso(m[1], m[2], m[3]), note = m[4].replace(/\s+:/g, ":").trim();
  if (age(date, local("America/New_York", now)) > 4) throw new Error(`Dewey Mountain's note is from ${date}`);
  const good = /ready to go|groomed|track ?set|skiable|now open|trails? (?:is|are) open/i.test(note), shut = /(?:mountain|center|trails?|all) (?:is|are|remains?) closed|closed (?:until|for the season|due)/i.test(note);
  if (!good && !shut) throw new Error("Dewey Mountain's note doesn't say if it's open");
  return { ...base, manualOpen: !shut, note: note.length > 240 ? `${note.slice(0, 240).replace(/\s\S*$/, "")}…` : note, source: `Dewey Mountain, ${date}` };
}
export const fetchDewey = async () => parseDewey(await get("https://www.deweymountain.com/", { type: "html", timeoutMs: 30000 }));

/* Kirkwood lists its Nordic trails in the same feed as its lifts. The board reads closed overnight (trailBoard). */
export function parseVailNordic(feeds) {
  const trails = feeds.flatMap(f => f.GroomingAreas || []).filter(a => /cross.?country|nordic/i.test(a.Name || "")).flatMap(a => a.Trails || a.Runs || []), byId = new Map(trails.map(t => [t.Id ?? t.Name, t]));
  if (!byId.size) throw new Error("no Nordic trails in the resort's feed");
  const open = [...byId.values()].filter(t => t.IsOpen === true);
  const s = { ...base, manualOpen: open.length > 0, trailsOpen: open.length, trailsTotal: byId.size, trailBoard: true, source: "Resort site" };
  // Closed today says little about tomorrow, so later days go by snow and weather and say to check.
  return open.length ? s : { ...s, next: { ...s, manualOpen: null, trailsOpen: null } };
}
