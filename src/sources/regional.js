// Lift and terrain status for ski areas outside the iSkiNY report: Ski Vermont's statewide conditions page,
// and the Berkshires' own snow reports. Each parser returns the same shape as resorts.js, and throws when a
// page no longer looks right, so a layout change reads as "status unknown" and never as open.
import { get } from "../http.js";

const text = s => String(s ?? "").replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;|\u00a0/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&#8217;|&rsquo;/g, "'").replace(/\s+/g, " ").trim();
const pct = (a, b) => (a != null && b ? Math.round(100 * a / b) : null);
const status = o => ({ liftsOpen: null, liftsHold: 0, liftsTotal: null, trailsOpen: null, trailsTotal: null, terrainPct: pct(o.trailsOpen, o.trailsTotal), groomersOnly: null, reportedBase: null, surfaceReport: null, note: null, notOpenYet: o.liftsOpen === 0, ...o });

export const URLS = {
  skivermont: "https://skivermont.com/conditions",
  jiminy: "https://api.jiminypeak.com/api/SnowReport",
  berkshireeast: "https://berkshireeast.com/winter/mountain-conditions",
  butternut: "https://skibutternut.com/the-mountain/trails-conditions/condition-report/",
  bousquet: "https://bousquetmountain.com/lift-trail-status/"
};

// "YYYY-MM-DD HH:MM" timestamps are resort-local; two days old is too old to call a hill open.
const tooOld = (stamp, now, days = 2) => { const t = Date.parse(String(stamp).slice(0, 10) + "T12:00:00Z"); return !Number.isFinite(t) || now - t > (days + 0.75) * 864e5; };

export function parseSkiVermont(html, loc, now = new Date()) {
  const card = html.split(/<div class="card">/).slice(1).find(c => new RegExp(`class="resort_logo_link" data-resort="${loc.skivt}"`).test(c));
  if (!card) throw new Error(`${loc.skivt} not on the Ski Vermont page`);
  const pair = k => { const m = card.match(new RegExp(`<span>\\s*(\\d+)\\s*/\\s*(\\d+)\\s*</span>\\s*${k}`)); return m ? [Number(m[1]), Number(m[2])] : null; };
  const lifts = pair("Lifts"), trails = pair("Trails"), stamp = (card.match(/pull_date">\s*([\d-]+ [\d:]+)/) || [])[1];
  const plan = (text(card).match(/Plan to Open [\d/]+/i) || [])[0];
  if (!lifts) { if (plan) return status({ liftsOpen: 0, note: plan, source: "Ski Vermont" }); throw new Error("no lift counts on the Ski Vermont card"); }
  if (tooOld(stamp, now)) throw new Error(`Ski Vermont's numbers are from ${stamp || "an unknown date"}`);
  return status({ liftsOpen: lifts[0], liftsTotal: lifts[1], trailsOpen: trails?.[0] ?? null, trailsTotal: trails?.[1] ?? null, source: `Ski Vermont, ${stamp.slice(0, 10)}` });
}

export function parseJiminy(d, loc, now = new Date()) {
  if (!d?.Report || !Array.isArray(d.Lifts) || !d.Lifts.length) throw new Error("Jiminy Peak feed changed shape");
  if (tooOld(d.Report.UpdatedOn, now)) throw new Error(`Jiminy Peak's report is from ${String(d.Report.UpdatedOn).slice(0, 10)}`);
  const L = d.Lifts.filter(x => x.Active), T = (d.Trails || []).filter(x => x.Active), up = x => x.Status?.OpenDay === true || x.Status?.OpenNight === true;
  const open = /^open/i.test(d.Report.ResortStatus || ""), surf = [d.Report.PrimarySurface, d.Report.SecondarySurface].filter(Boolean).map(s => s.replace(/_/g, " ")).join(" / ");
  return status({ liftsOpen: open ? L.filter(up).length : 0, liftsHold: L.filter(x => x.Status?.OnHold).length, liftsTotal: L.length, trailsOpen: open ? T.filter(up).length : 0, trailsTotal: T.length || null,
    reportedBase: d.Report.DepthMax ?? null, surfaceReport: surf || null, groomersOnly: /machine groomed/i.test(surf) && !/powder/i.test(surf) ? true : null, source: `Jiminy Peak snow report, ${d.Report.UpdatedOn.slice(0, 10)}` });
}

export function parseBerkshireEast(html) {
  const n = k => { const m = text(html).match(new RegExp(`${k}\\s+(\\d+)\\s*/\\s*(\\d+)\\s+${k} Open`)); return m ? [Number(m[1]), Number(m[2])] : null; };
  const l = n("Lifts"), t = n("Trails");
  if (!l) throw new Error("no lift counts on Berkshire East's page");
  return status({ liftsOpen: l[0], liftsTotal: l[1], trailsOpen: t?.[0] ?? null, trailsTotal: t?.[1] ?? null, source: "Berkshire East" });
}

export function parseButternut(html, loc, now = new Date()) {
  const cell = k => { const m = html.match(new RegExp(`<td>${k}</td><td>([\\s\\S]*?)</td>`)); return m ? text(m[1]) : null; };
  const lifts = cell("Open Lifts"), trails = cell("Open Trails"), upd = (cell("Last Updated") || "").match(/(\d+)\/(\d+)\/(\d{4})/);
  if (lifts == null || !/^\d+$/.test(lifts)) throw new Error("no lift count on Butternut's page");
  const date = upd ? `${upd[3]}-${upd[1].padStart(2, "0")}-${upd[2].padStart(2, "0")}` : null;
  if (Number(lifts) > 0 && tooOld(date, now, 3)) throw new Error(`Butternut's report is from ${date || "an unknown date"}`);
  const rows = k => (html.match(new RegExp(`<table class="ski-report-table ${k}-table">([\\s\\S]*?)</table>`)) || [])[1]?.match(/<td class="status-(open|closed)"/g)?.length ?? null;
  const base = Number((cell("Base Depth") || "").match(/\d+/)?.[0] ?? NaN), open = Number(lifts) > 0;
  return status({ liftsOpen: Number(lifts), liftsTotal: loc?.liftsTotal ?? null, trailsOpen: Number(trails) || 0, trailsTotal: loc?.trailsTotal ?? rows("trails"), reportedBase: open && Number.isFinite(base) ? base : null, note: open ? null : (cell("Hours") || "").slice(0, 160) || null, source: `Ski Butternut${date ? `, ${date}` : ""}` });
}

export function parseBousquet(html) {
  const t = text(html), names = ["Blue Chair", "Yellow Chair", "Ski Carpet"];
  const st = names.map(n => (t.match(new RegExp(`${n}\\s*:?\\s*(Open|Closed|On Hold)`, "i")) || [])[1]);
  if (st.slice(0, 2).some(x => !x)) throw new Error("no chairlift status on Bousquet's page");
  const known = st.filter(Boolean);
  return status({ liftsOpen: known.filter(x => /open/i.test(x)).length, liftsHold: known.filter(x => /hold/i.test(x)).length, liftsTotal: known.length, note: (t.match(/Target Opening date [^.|]{1,40}?(?= Blue Chair)/i) || [])[0] || null, source: "Bousquet Mountain" });
}

const PARSE = { skivermont: parseSkiVermont, jiminy: parseJiminy, berkshireeast: parseBerkshireEast, butternut: parseButternut, bousquet: parseBousquet };
export const REGIONAL = Object.keys(PARSE);
const pages = {};
// Each page is fetched once per run, however many resorts read it.
export async function fetchRegional(loc) {
  const op = loc.operator;
  pages[op] ||= get(URLS[op], { type: op === "jiminy" ? "json" : "html", timeoutMs: 30000, retries: 1, retryDelays: [10] });
  return PARSE[op](await pages[op], loc);
}
