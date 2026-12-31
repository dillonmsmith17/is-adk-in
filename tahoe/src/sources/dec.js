// NYS DEC Adirondack backcountry pages: the Lake Colden snow stake, avalanche wording, hazard advisories
// and trail notices. DEC updates these about weekly (Thursdays), so everything carries its date.
// Built against real snapshots in test/fixtures; `npm run probe` re-checks it live.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { get } from "../http.js";

export const DEC_MAIN = "https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry";
export const DEC_INFO = `${DEC_MAIN}/backcountry-information-for-adirondack-park`;
const LEVELS = { low: 1, moderate: 2, considerable: 3, high: 4, extreme: 5 };

const clean = s => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;|\u00a0/g, " ").replace(/&amp;/g, "&")
  .replace(/&#0?39;|&#8217;|&rsquo;|’/g, "'").replace(/&quot;|&ldquo;|&rdquo;|[“”]/g, '"').replace(/\s+/g, " ").replace(/ ([.,;:!?])/g, "$1").trim();
const items = html => [...html.replace(/<(script|style|nav)[\s\S]*?<\/\1>/g, "").matchAll(/<(li|p)\b[^>]*>([\s\S]*?)(?=<\/\1>|<li\b|<ul\b)/g)].map(m => clean(m[2])).filter(Boolean);
const iso = (m, d, y) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const sentences = t => t.replace(/\b(Mr|Mt|Mtn|Mtns|St|Jct|Rt|Rte)\./g, "$1\u0001").match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g)?.map(s => s.replace(/\u0001/g, ".").trim()) || [];

// The highest rating DEC words out ("Considerable Avalanche Danger exists", "avalanche danger is High").
export function avalancheLevel(text) {
  let level = null;
  const W = "low|moderate|considerable|high|extreme";
  for (const re of [new RegExp(`\\b(${W})\\s+avalanche\\s+(?:danger|risk|hazard)`, "gi"), new RegExp(`avalanche\\s+(?:danger|risk|hazard)\\s+(?:level\\s+)?(?:is|remains|rated|has (?:risen|increased) to)\\s+(?:currently\\s+)?(${W})\\b`, "gi")])
    for (const m of text.matchAll(re)) level = Math.max(level ?? 0, LEVELS[m[1].toLowerCase()]);
  return level;
}

export function parseDec(mainHtml, infoHtml) {
  const main = clean(mainHtml), info = clean(infoHtml), all = `${main} ${info}`;
  const dm = info.match(/New this week \((\d{1,2})\/(\d{1,2})\/(\d{4})\)/i), d2 = main.match(/Know Before You Go \((\d{1,2})\/(\d{1,2})\/(\d{2})\)/i);
  const dates = [dm && iso(dm[1], dm[2], dm[3]), d2 && iso(d2[1], d2[2], `20${d2[3]}`)].filter(Boolean).sort();
  const date = dates.at(-1) || null;
  if (!date) throw new Error("DEC page layout changed: no update date found");

  let stake = null;
  const s = all.match(/As of(?: the morning of)? (\d{1,2})\/(\d{1,2})[^.]{0,80}?depths? (?:was|were)[^.]{0,40}?(\d+(?:\.\d+)?)\s*(?:"|''|inches)[^.]{0,120}?Lake Colden/i);
  if (s) { let y = Number(date.slice(0, 4)); if (iso(s[1], s[2], y) > date) y--; stake = { depth: Number(s[3]), date: iso(s[1], s[2], y), elev: 2750, label: "DEC's Lake Colden stake" }; }

  const li = [...items(infoHtml), ...items(mainHtml)];
  const avyItems = li.filter(t => /avalanche (danger|risk|hazard|terrain|condition|warning)/i.test(t));
  const level = avalancheLevel(avyItems.join(" "));
  const avyText = level ? avyItems.map(t => sentences(t).filter(x => /avalanche/i.test(x)).join(" ")).find(t => avalancheLevel(t) === level) || null : null;
  const stay = li.flatMap(sentences).find(t => /(stay(?:ing)? out of|avoid) the (?:backcountry|high peaks)/i.test(t)) || null;
  const hazard = li.flatMap(sentences).find(t => /trails are (?:incredibly |extremely |very )?hazardous/i.test(t)) || null;
  return { date, stake, avalanche: { level, text: avyText }, advisory: stay ? [hazard, stay].filter(Boolean).join(" ") : null, items: [...new Set(li)] };
}

// Notices naming one of a tour's trails, plus an explicit closure of that trail.
export function noticesFor(loc, dec) {
  const names = loc.decTrails || [];
  if (!names.length || !dec?.items) return { notices: [], closed: null };
  const esc = n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hit = dec.items.flatMap(sentences).filter(t => t.length < 420 && /\b(is|are|was|were|has|have|been|will|closed|flooded)\b/i.test(t) && names.some(n => new RegExp(esc(n), "i").test(t)));
  const closed = hit.find(t => names.some(n => new RegExp(`${esc(n)}(?: trail)? (?:is|remains|has been) (?:currently |temporarily )?closed`, "i").test(t))) || null;
  return { notices: [...new Set(hit)].slice(0, 3), closed };
}

const dayMs = 864e5;
export const ageDays = (date, today) => Math.round((Date.parse(today) - Date.parse(date)) / dayMs);

export async function fetchDec() {
  const main = await get(DEC_MAIN, { type: "text", retries: 1, retryDelays: [5] });
  const info = await get(DEC_INFO, { type: "text", retries: 1, retryDelays: [5] });
  return parseDec(main, info);
}

// Keep the last good read: a dropped fetch must not erase a warning.
export async function withDecCache(dec, issues, path) {
  if (dec) { await mkdir(new URL(".", path), { recursive: true }); await writeFile(path, JSON.stringify(dec)); return dec; }
  try { const c = JSON.parse(await readFile(path, "utf8")); issues.push(`DEC's page didn't load this run; using its ${c.date} update.`); return c; }
  catch { return null; }
}
