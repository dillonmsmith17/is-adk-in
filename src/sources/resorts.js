// Lift and terrain status for Adirondack resorts, from the iSkiNY (Ski Areas of New York) regional snow report.
// One page covers every Adirondack area: open status, lifts open, trails open, base depth, surface, comments.
// Whiteface, Gore and others block automated requests to their own sites, so this is the one source.
// Built against a real snapshot in test/fixtures; `npm run probe` re-checks it live.
import { get } from "../http.js";

export const ISKINY_URL = "https://www.iskiny.com/snow-reports/adirondacks-region";

const clean = s => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&")
  .replace(/&#0?39;|&#8217;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const num = v => { const m = String(v ?? "").match(/\d+/); return m ? Number(m[0]) : null; };

// Parse every resort card on the page into { slug: card }.
export function parseIskiny(html) {
  const out = {};
  const cards = html.split(/<h4 data-interaction-id="[^"]*" class="[^"]*e-heading-base[^"]*"[^>]*>/).slice(1);
  for (const c of cards) {
    const name = clean(c.slice(0, c.indexOf("</h4>")));
    const slug = (c.match(/href="\/mountains\/([a-z0-9-]+)\/"/) || [])[1];
    if (!slug || !name) continue;
    const status = clean((c.match(/sany-events__content">([\s\S]*?)<\/div>/) || [])[1]).replace(/\s*~\s*https?:\/\/\S+$/, "");
    const fields = {};
    for (const m of c.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)) fields[clean(m[1])] = clean(m[2]);
    const comment = clean((c.match(/sany-detailed-events__content">([\s\S]*?)<\/div>/) || [])[1]);
    out[slug] = { name, slug, status, fields, comment };
  }
  if (!Object.keys(out).length) throw new Error("no resort cards found on the iSkiNY page (layout may have changed)");
  return out;
}

// One card -> the common lift-status shape the engine uses.
// liftsTotal / trailsTotal come from config (iSkiNY only reports what's open).
export function cardToStatus(card, loc = {}) {
  if (!card) throw new Error(`resort not on the iSkiNY page (${loc.iskiny})`);
  const f = card.fields;
  const isOpen = /^open\b/i.test(card.status);
  const liftsOpen = isOpen ? (num(f["Lifts Open: Day"]) ?? 0) : 0;
  const trailsOpen = isOpen ? num(f["Trails Open"]) : 0;
  if (loc.nordic) return { liftsOpen: null, liftsTotal: null, trailsOpen, trailsTotal: null, terrainPct: null, manualOpen: isOpen, groomersOnly: null, reportedBase: null,
    surfaceReport: f["Surface Conditions"] && f["Surface Conditions"] !== "-" ? f["Surface Conditions"] : null, note: (isOpen ? card.comment : card.status || card.comment).slice(0, 240) || null, notOpenYet: !isOpen, source: "iSkiNY snow report" };
  const base = String(f["Base Depth"] || "").match(/(\d+)\D+(\d+)|(\d+)/);
  const reportedBase = base ? Number(base[2] || base[3] || base[1]) : null;
  return {
    liftsOpen, liftsHold: 0, liftsTotal: loc.liftsTotal ?? null,
    trailsOpen, trailsTotal: loc.trailsTotal ?? null,
    terrainPct: trailsOpen != null && loc.trailsTotal ? Math.round(100 * trailsOpen / loc.trailsTotal) : null,
    groomersOnly: /machine groomed/i.test(f["Surface Conditions"] || "") && !/powder/i.test(f["Surface Conditions"] || "") ? true : null,
    reportedBase, surfaceReport: f["Surface Conditions"] && f["Surface Conditions"] !== "-" ? f["Surface Conditions"] : null,
    note: (isOpen ? card.comment : card.status || card.comment).slice(0, 240) || null,
    notOpenYet: !isOpen,
    source: "iSkiNY snow report"
  };
}

const cache = {};
// One request per regional page per run. loc.iskinyPage picks the region (default: Adirondacks).
export async function fetchIskiny(page = "adirondacks-region") {
  cache[page] ||= get(ISKINY_URL.replace("adirondacks-region", page), { type: "html", timeoutMs: 30000, retries: 2, retryDelays: [5, 15] }).then(parseIskiny);
  return cache[page];
}

export async function fetchResortStatus(loc) {
  return cardToStatus((await fetchIskiny(loc.iskinyPage))[loc.iskiny], loc);
}
