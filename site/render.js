// Pure page templates: data in, HTML out. The build runs these to write real pages, and the browser runs the
// same ones to refresh them, so the two can't drift.
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DNAME = ["", "Low", "Moderate", "Considerable", "High", "Extreme"], n = x => Math.round(x), ft = x => (Math.round(x / 100) * 100).toLocaleString("en-US");
const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], wd = d => WD[new Date(`${d}T12:00:00Z`).getUTCDay()];
const md = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const vh = s => `<span class="vh">${s}</span>`;
const say = t => esc(t).replace(/(\d)&quot;/g, "$1″").replace(/\b\d{4}-\d\d-\d\d\b/g, md);
const nm = s => esc(s).replace(/ · /g, "\u00a0· ");

export const localDate = (tz, now) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
// Pages can be hours old. Pick the day by the calendar where the mountains are, not by when the build ran:
// after midnight, yesterday's "tomorrow" becomes today.
export function dayIndex(data, now) {
  const days = data.locations[0]?.days || [], t = localDate(data.site.timezone, now), i = days.findIndex(d => d.date === t);
  return i >= 0 ? { i, stale: false } : { i: t < days[0]?.date ? 0 : days.length - 1, stale: true };
}
export function ago(iso, now) {
  const m = Math.max(0, Math.round((now - new Date(iso)) / 60000));
  return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 36 * 60 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`;
}
const stamp = (iso, tz) => new Date(iso).toLocaleString("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit" });

/* ---------- Page shell ---------- */
export function shell({ data, v, root, title, desc, path, body, view, id }) {
  const S = data.site, url = S.url + path;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(S.name)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(S.url)}assets/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(S.name)}"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="${S.themeColor[0]}" media="(prefers-color-scheme: light)"><meta name="theme-color" content="${S.themeColor[1]}" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${root}assets/icon.svg" type="image/svg+xml"><link rel="icon" href="${root}assets/icon-192.png" sizes="192x192"><link rel="apple-touch-icon" href="${root}assets/icon-192.png"><link rel="manifest" href="${root}manifest.webmanifest">
<link rel="preload" href="${root}assets/display.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="${root}assets/body.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${root}base.css?v=${v}"><link rel="stylesheet" href="${root}theme.css?v=${v}">
<script type="module" src="${root}app.js?v=${v}"></script>
</head>
<body data-view="${view}" data-root="${root}"${id ? ` data-id="${esc(id)}"` : ""} data-built="${data.generatedAt}">
<a class="skip" href="#main">Skip to the calls</a>
<div class="wrap" id="app">${body}</div>
</body>
</html>
`;
}

const footer = (D, root) => { const S = D.site; return `<footer>
  <span class="sig">${esc(S.signature)}</span>
  <p>YES means it's worth the trip today. It isn't an avalanche forecast. You make the call on the hill.</p>
  <nav aria-label="About"><a href="${root}how/">How it works</a><a href="${esc(S.sister.url)}">${esc(S.sister.name)}</a><a href="https://github.com/${esc(S.repo)}">Source</a></nav>
</footer>`; };
const brand = (S, root, link) => { const inner = `<small>${esc(S.lead)}</small> In?`; return `<div class="bumper sign screws"><h1>${link ? `<a href="${root || "./"}">${inner}</a>` : inner}</h1></div>`; };

/* ---------- Front page ---------- */
const FLAG_ORDER = { avy: 0, road: 1, nws: 2, lifts: 3, wind: 4, rain: 5 };
const pills = (flags, max) => { const f = [...(flags || [])].sort((a, b) => FLAG_ORDER[a.kind] - FLAG_ORDER[b.kind]).filter((x, i, a) => a.findIndex(y => y.text === x.text) === i).slice(0, max); return f.length ? `<span class="flags">${f.map(x => `<span class="flag ${x.kind}">${esc(x.text)}</span>`).join("")}</span>` : ""; };
// Only flags serious enough for the front page. Everything else is on the spot's page.
const major = d => { const f = d.flags || []; return f.find(x => x.kind === "avy") || f.find(x => x.kind === "road" && /closed/i.test(x.text)) || f.find(x => x.kind === "lifts") || f.find(x => x.kind === "nws" && x.stop); };
// Nordic is its own category, whether it's a groomed center or a free trail.
export const cat = l => l.nordic ? "nordic" : l.kind;
const newSnow = d => d.overnight >= 1 ? [d.overnight, "overnight"] : [d.s72, "last 3 days"];

function tile(l, i, root) {
  const d = l.days[i], t = l.days[i + 1], f = major(d), [q, ql] = newSnow(d);
  return `<li><a class="tile ${d.yes ? "yes" : "no"}" href="${root}spot/${l.id}/">
    <span class="name">${nm(l.name)}</span>
    <span class="verdict">${d.yes ? "YES" : "NO"}</span>
    <span class="meta"><span class="fig"><b>${n(q)}″</b> <span>${ql}</span></span>${t ? `<span class="fig r${n(t.overnight) >= 1 ? " on" : ""}"><b>${n(t.overnight)}″</b> <span>tonight</span></span>` : ""}</span>
    ${t ? `<span class="next"><span>${wd(t.date)}</span> <b class="${t.yes ? "y" : "n"}">${t.yes ? "YES" : "NO"}</b></span>` : ""}
    ${f ? pills([f], 1) : ""}</a></li>`;
}

const betLine = d => { const t = [d.overnight >= 3 && d.s72 > d.overnight + 1 ? `${n(d.overnight)}″ overnight` : null, d.surface.toLowerCase(), d.wind.top.gust >= 35 ? `${d.wind.top.gust} mph up top` : null].filter(Boolean).join(", "); return t[0].toUpperCase() + t.slice(1); };
const bet = (l, d, root) => `<li><a class="bet" href="${root}spot/${l.id}/"><span class="bn">${nm(l.name)}</span> <span class="bw">${esc(betLine(d))}</span> <b class="bq">${d.s72 >= 3 ? n(d.s72) : d.depth}″ <small>${d.s72 >= 3 ? "3 days" : "base"}</small></b></a></li>`;
function bets(D, pool, i, root) {
  const top = pool.filter(l => l.days[i].yes).sort((a, b) => b.days[i].score - a.days[i].score).slice(0, 3);
  if (top.length) return `<section class="bets" aria-labelledby="bets-h"><h2 id="bets-h">Best bets today</h2><ol>${top.map(l => bet(l, l.days[i], root)).join("")}</ol></section>`;
  const why = {}; for (const l of pool) { const w = l.days[i].why, k = /avy danger|avalanche/i.test(w) ? "avalanche danger" : /Warning$/.test(w) ? "storm warnings" : /Lift|open|early/i.test(w) ? "lifts not running" : /closed/i.test(w) ? "closed roads or trails" : /Base|coverage/i.test(w) ? "thin cover" : /wind|blowing/i.test(w) ? "wind" : "the surface"; why[k] = (why[k] || 0) + 1; }
  const [a, b] = Object.entries(why).sort((x, y) => y[1] - x[1]).map(x => x[0]), t = pool.filter(l => l.days[i + 1]?.yes).sort((x, y) => y.days[i + 1].score - x.days[i + 1].score).slice(0, 3), nd = pool[0]?.days[i + 1];
  return `<section class="bets none" aria-labelledby="bets-h"><h2 id="bets-h">Nothing's in today</h2><p>Mostly ${a}${b ? ` and ${b}` : ""}. ${t.length ? `${wd(nd.date)} looks better: ${t.map(l => `<a href="${root}spot/${l.id}/">${esc(l.name)}</a>`).join(", ")}.` : nd ? `${wd(nd.date)} doesn't look better yet.` : ""}</p></section>`;
}
const banner = D => (D.banner || []).map(b => `<div class="banner ${b.kind}" role="note"><p>${say(b.text)}</p> <a href="${esc(b.link)}">${esc(b.cta)}</a></div>`).join("");
const notes = D => D.issues.length ? `<details class="notice"><summary>${D.issues.length === 1 ? "One source is" : `${D.issues.length} sources are`} having trouble</summary><ul>${D.issues.map(i => `<li>${esc(i)}</li>`).join("")}</ul></details>` : "";

export function home(D, { now, root = "", kind = "all", near = false, only = false, view = "list", sel = null }) {
  const S = D.site, { i, stale } = dayIndex(D, now), pool = near ? D.locations.filter(l => l.near) : D.locations;
  const typed = pool.filter(l => kind === "all" || cat(l) === kind), shown = typed.filter(l => !only || l.days[i].yes), yes = typed.filter(l => l.days[i].yes).length, hrs = (now - new Date(D.generatedAt)) / 36e5;
  const chip = (id, label, on, extra = "") => `<button type="button" class="chip" id="f-${id}" aria-pressed="${on}"${extra}>${label}</button>`;
  // With everything showing, Nordic gets its own section after the downhill and touring regions.
  const split = (kind === "all" || kind === "nordic") && pool.some(l => l.nordic), secs = split ? [...D.regions, { id: "nordic", name: "Nordic" }] : D.regions, inSec = (l, id) => split && l.nordic ? id === "nordic" : l.region === id;
  const groups = secs.map(R => {
    const all = typed.filter(l => inSec(l, R.id)), it = shown.filter(l => inSec(l, R.id)).sort((a, b) => b.days[i].yes - a.days[i].yes || b.days[i].score - a.days[i].score); if (!it.length) return "";
    return `<section class="region" aria-labelledby="r-${R.id}"><div class="region-head"><h2 id="r-${R.id}">${esc(R.name)}</h2><span class="count">${all.filter(l => l.days[i].yes).length} of ${all.length} in</span></div><ul class="grid">${it.map(l => tile(l, i, root)).join("")}</ul></section>`;
  }).join("");
  return `<header class="hero"><div class="post">${brand(S, root, false)}<p class="arrow sign"><span>${wd(D.locations[0].days[i].date)}</span> <b>${yes}</b> of ${typed.length} in</p></div>
  <p class="tagline">Yes or no for ${esc(S.tagline.map(x => x.startsWith("Nordic") ? x : x.toLowerCase()).join(", ").replace(/, ([^,]*)$/, S.tagline.length > 2 ? ", and $1" : " and $1"))}</p>
  <p class="when${stale || hrs > 8 ? " old" : ""}">${stale ? `These calls are out of date. Last update ${stamp(D.generatedAt, S.timezone)}.` : i > 0 ? `From last night's forecast. Updated <time datetime="${D.generatedAt}">${ago(D.generatedAt, now)}</time>.` : `Updated <time datetime="${D.generatedAt}">${ago(D.generatedAt, now)}</time>`}</p></header>
  <main id="main" tabindex="-1">${banner(D)}${notes(D)}${stale ? "" : bets(D, kind === "all" ? typed.filter(l => !l.nordic) : typed, i, root)}
  <div class="controls" role="group" aria-label="Filter the spots">${chip("all", "All", kind === "all")}${chip("resort", "Resorts", kind === "resort")}${chip("tour", "Touring", kind === "tour")}${chip("nordic", "Nordic", kind === "nordic")}<span class="gap"></span>${chip("in", "Only what's in", only)}${S.near ? chip("near", esc(S.near.label), near) : ""}${chip("map", "Map", view === "map")}</div>
  <p class="vh" aria-live="polite" id="live">${shown.length} spots shown</p>
  ${view === "map" ? mapView(D, shown, i, root, sel) : ""}
  ${groups || `<p class="empty">Nothing matches. ${only ? "Turn off “Only what's in” to see everything." : ""}</p>`}</main>
  ${footer(D, root)}`;
}

/* ---------- Map ---------- */
export function project(map, W = 360) {
  const [x0, y0, x1, y1] = map.box, k = Math.cos((y0 + y1) / 2 * Math.PI / 180), s = W / ((x1 - x0) * k), H = (y1 - y0) * s;
  return { W, H, at: (lon, lat) => [(lon - x0) * k * s, (y1 - lat) * s] };
}
// A closure comes as a box around its two ends. Find those ends on the road and return the stretch between them.
export function closedStretch(lines, x) {
  const far = (a, b) => Math.hypot((a[0] - b[0]) * .77, a[1] - b[1]), [s, n] = x.lat, [w, e] = x.lon; let best = null;
  for (const g of lines) {
    const pts = g.slice(1).flatMap((b, k) => { const a = g[k], m = Math.ceil(far(a, b) / .002) || 1; return Array.from({ length: m }, (_, j) => [a[0] + (b[0] - a[0]) * j / m, a[1] + (b[1] - a[1]) * j / m]); }).concat([g.at(-1)]);
    const near = q => pts.reduce((o, p, k) => { const d = far(p, q); return d < o[0] ? [d, k] : o; }, [9, 0]);
    for (const [p, q] of [[[w, s], [e, n]], [[w, n], [e, s]]]) { const a = near(p), b = near(q), d = a[0] + b[0]; if (!best || d < best.d) best = { d, at: pts.slice(Math.max(0, Math.min(a[1], b[1]) - 1), Math.max(a[1], b[1]) + 2) }; }
  }
  return best && best.d < .03 ? best.at : null;   // farther than that, the closure is off this map
}
export function mapView(D, shown, i, root, sel) {
  if (!D.map) return "";
  const P = project(D.map), path = (r, close) => `M${r.map(p => P.at(p[0], p[1]).map(v => v.toFixed(1)).join(",")).join("L")}${close ? "Z" : ""}`;
  const placed = [], label = (x, y, t) => { const w = t.length * 4.7 + 6; for (const [dx, dy, a] of [[8, 3, "start"], [-8, 3, "end"], [0, -9, "middle"], [0, 15, "middle"]]) { const x0 = a === "start" ? x + dx : a === "end" ? x + dx - w : x - w / 2, b = [x0, y + dy - 8, x0 + w, y + dy + 3]; if (b[0] < 2 || b[2] > P.W - 2 || placed.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) continue; placed.push(b); return `<text x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${a}">${esc(t)}</text>`; } return ""; };
  const pts = shown.map(l => ({ l, d: l.days[i], p: P.at(l.lon, l.lat) })).sort((a, b) => a.d.score - b.d.score);
  for (const { p } of pts) placed.push([p[0] - 5, p[1] - 5, p[0] + 5, p[1] + 5]);
  // Shields go down before the names, on the clearest stretch of each road. Long roads get two.
  const hits = b => b[0] < 2 || b[2] > P.W - 2 || b[1] < 2 || b[3] > P.H - 2 || placed.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
  const roads = D.map.roads || [], shield = r => { const w = r.ref.length * 4.6 + 6, L = r.lines.map(g => g.map(p => P.at(...p))), all = []; for (const g of L) for (let k = 1; k < g.length; k++) { const [a, b] = [g[k - 1], g[k]], m = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4)); for (let j = 0; j < m; j++) all.push([a[0] + (b[0] - a[0]) * j / m, a[1] + (b[1] - a[1]) * j / m]); }
    const want = all.length > 90 ? [.3, .75] : [.5], out = []; for (const f of want) { const c = Math.floor(all.length * f), reach = Math.floor(all.length / want.length / 2); for (let o = 0; o <= reach; o++) { const q = [all[c + o], all[c - o]].find(q => q && !hits([q[0] - w / 2 - 3, q[1] - 6, q[0] + w / 2 + 3, q[1] + 6])); if (!q) continue; placed.push([q[0] - w / 2 - 1, q[1] - 6.5, q[0] + w / 2 + 1, q[1] + 6.5]); out.push(`<g class="sh${r.major ? " maj" : ""}"><rect x="${(q[0] - w / 2).toFixed(1)}" y="${(q[1] - 5).toFixed(1)}" width="${w.toFixed(1)}" height="10" rx="2.5"/><text x="${q[0].toFixed(1)}" y="${(q[1] + 2.8).toFixed(1)}" text-anchor="middle">${esc(r.ref)}</text></g>`); break; } } return out.join(""); };
  // Closed stretches from the road feed, drawn over the road they're on.
  const shut = i > 0 ? [] : roads.flatMap(r => D.roads?.[r.ref]?.status === "CLOSED" ? (D.roads[r.ref].spans || []).map(x => closedStretch(r.lines, x)).filter(Boolean) : []);
  const names = new Map(), town = a => { for (const [t, la, lo] of a) { const [x, y] = P.at(lo, la); if (hits([x - 2, y - 2, x + 2, y + 2])) continue; const s = label(x, y, t); if (s) placed.push([x - 3, y - 3, x + 3, y + 3]), names.set(t, `<circle class="dot-t" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.6"/>${s}`); } };
  town(D.map.towns.slice(0, 3));
  const shields = [...roads].sort((a, b) => !!b.major - !!a.major).map(shield).join(""), spots = [...pts].reverse().filter(x => x.d.yes).map(x => label(...x.p, x.l.name)).join("");
  town(D.map.towns.slice(3));
  const s = shown.find(l => l.id === sel) || pts.at(-1)?.l, sd = s?.days[i];
  return `<section class="mapwrap" aria-label="Map of the spots. The same spots are listed below."><svg class="map" id="map" viewBox="0 0 ${P.W} ${P.H.toFixed(0)}" role="img" aria-label="${pts.filter(x => x.d.yes).length} of ${pts.length} spots are in">
    ${D.map.borders.map(b => `<path class="border" d="${path(b)}"/>`).join("")}${D.map.lakes.map(b => `<path class="lake" d="${path(b, true)}"/>`).join("")}
    ${roads.map(r => `<path class="road${r.major ? " maj" : ""}" d="${r.lines.map(g => path(g)).join("")}"/>`).join("")}${shut.length ? `<path class="road shut" d="${shut.map(g => path(g)).join("")}"/>` : ""}
    ${pts.map(({ l, d, p }) => `<rect class="pin ${d.yes ? "yes" : "no"}${l === s ? " sel" : ""}" data-id="${l.id}" x="${(p[0] - (d.yes ? 5 : 3.5)).toFixed(1)}" y="${(p[1] - (d.yes ? 5 : 3.5)).toFixed(1)}" width="${d.yes ? 10 : 7}" height="${d.yes ? 10 : 7}" rx="1.5"/>`).join("")}
    <g class="shields" aria-hidden="true">${shields}</g><g class="names">${spots}</g><g class="towns">${[...names.values()].join("")}</g></svg>
    ${s ? `<a class="mapcard ${sd.yes ? "yes" : "no"}" href="${root}spot/${s.id}/"><b>${sd.yes ? "YES" : "NO"}</b> <span><strong>${esc(s.name)}</strong> ${esc(sd.report)}</span></a>` : ""}<p class="foot">Tap near a marker to read its call.${shut.length ? " Closed roads are in red." : ""} ${roads.length ? `Roads and lakes © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.` : ""}</p></section>`;
}

/* ---------- Charts: drawn at phone size, so labels stay readable ---------- */
const DOW = d => WD[new Date(`${d}T12:00:00Z`).getUTCDay()].slice(0, 2);
function bars(l, i, vals, { unit, step, line, lineLabel, label, rain }) {
  const W = 340, H = 158, L = 26, B = 22, T = 18, N = vals.length, ti = 6 + i, max = Math.max(step * 2, Math.ceil(Math.max(...vals, line || 0) / step) * step), y = v => T + (H - T - B) * (1 - v / max), bw = (W - L) / N, g = [];
  const ticks = max / step > 5 ? step * Math.ceil(max / step / 4) : step;
  for (let v = 0; v <= max; v += ticks) g.push(`<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="ax"/><text x="${L - 5}" y="${y(v) + 3.5}" text-anchor="end" class="t">${v}</text>`);
  const fx = L + bw * (ti + 1); if (fx < W - 30) g.push(`<rect x="${fx}" y="${T - 6}" width="${W - fx}" height="${H - T - B + 6}" class="fcst"/><text x="${fx + 5}" y="${T + 2}" class="t">forecast</text>`);
  vals.forEach((v, k) => { const x = L + bw * k + bw * .16, w = bw * .68, f = k > ti; if (v > 0) g.push(`<rect x="${x.toFixed(1)}" width="${w.toFixed(1)}" y="${y(v).toFixed(1)}" height="${(y(0) - y(v)).toFixed(1)}" rx="2" class="bar${f ? " f" : ""}${k === ti ? " now" : ""}"/>`); if (n(v) >= 1) g.push(`<text x="${(x + w / 2).toFixed(1)}" y="${(y(v) - 4).toFixed(1)}" text-anchor="middle" class="t v">${n(v)}</text>`); if (rain?.[k]) g.push(`<circle cx="${(x + w / 2).toFixed(1)}" cy="${y(0) + 4.5}" r="2.4" class="rain"/>`); g.push(`<text x="${(x + w / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="t${k === ti ? " b" : ""}">${DOW(l.series.dates[k])}</text>`); });
  if (line) g.push(`<line x1="${L}" x2="${W}" y1="${y(line)}" y2="${y(line)}" class="lim"/><text x="${W - 2}" y="${y(line) - 5}" text-anchor="end" class="t lt">${lineLabel}</text>`);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}: ${vals.map((v, k) => `${DOW(l.series.dates[k])} ${n(v)}${unit}`).join(", ")}">${g.join("")}</svg>`;
}
function temps(l, i) {
  const { hi, lo, dates } = l.series, W = 340, H = 150, L = 26, B = 22, T = 16, mn = Math.floor((Math.min(...lo, 30) - 4) / 10) * 10, mx = Math.ceil((Math.max(...hi, 34) + 6) / 10) * 10, y = v => T + (H - T - B) * (1 - (v - mn) / (mx - mn)), bw = (W - L) / hi.length, ti = 6 + i;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Highs and lows: ${hi.map((h, k) => `${DOW(dates[k])} ${h} and ${lo[k]}`).join(", ")}"><line x1="${L}" x2="${W}" y1="${y(32)}" y2="${y(32)}" class="lim cold"/><text x="${L - 5}" y="${y(32) + 3.5}" text-anchor="end" class="t">32°</text>${hi.map((h, k) => { const x = L + bw * (k + .5); return `<rect x="${(x - 5).toFixed(1)}" width="10" y="${y(h).toFixed(1)}" height="${Math.max(6, y(lo[k]) - y(h)).toFixed(1)}" rx="5" class="bar${k > ti ? " f" : ""}${k === ti ? " now" : ""}"/><text x="${x.toFixed(1)}" y="${(y(h) - 4).toFixed(1)}" text-anchor="middle" class="t v">${h}</text><text x="${x.toFixed(1)}" y="${H - 6}" text-anchor="middle" class="t${k === ti ? " b" : ""}">${DOW(dates[k])}</text>`; }).join("")}</svg>`;
}
// The mountain in section, with the band most people ski and where the last storm's rain line sat.
function profile(l, d) {
  const b = l.bands, sl = d.snowLine && d.snowLine.hit !== "none" ? d.snowLine : null, W = 340, H = 190, L = 58, R = 96, T = 18, Bm = 16, lo = Math.min(b.bottom, sl?.line ?? b.bottom) - (b.top - b.bottom) * .12, hi = b.top, y = e => T + (H - T - Bm) * (1 - (e - lo) / (hi - lo)), v = f => b.bottom + (b.top - b.bottom) * f, x0 = L, w = W - L - R;
  const ridge = [[0, 0], [.1, .16], [.2, .3], [.27, .5], [.34, .58], [.4, .52], [.5, .8], [.57, 1], [.64, .86], [.74, .66], [.82, .6], [.9, .38], [1, .22]].map(([a, f]) => `${(x0 + w * a).toFixed(1)},${y(v(f)).toFixed(1)}`).join("L"), shape = `M${ridge}L${x0 + w},${H - Bm}L${x0},${H - Bm}Z`, c = `c${l.id}`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${ft(b.bottom)} to ${ft(b.top)} feet. Most of the skiing is ${ft(b.coreLo)} to ${ft(b.coreHi)}.${sl ? ` Rain line near ${ft(sl.line)}.` : " All snow."}"><defs><clipPath id="${c}"><path d="${shape}"/></clipPath></defs><path d="${shape}" class="mtn"/><g clip-path="url(#${c})"><rect x="0" width="${W}" y="${y(b.coreHi)}" height="${y(b.coreLo) - y(b.coreHi)}" class="core"/>${sl ? `<rect x="0" width="${W}" y="${y(sl.line)}" height="${H}" class="wet"/>` : ""}</g><path d="M${ridge}" class="ridge"/>
  <text x="${L - 8}" y="${y(b.top) + 4}" text-anchor="end" class="t v">${ft(b.top)}</text><text x="${L - 8}" y="${y(b.bottom) + 4}" text-anchor="end" class="t v">${ft(b.bottom)}</text><text x="${W - R + 10}" y="${(y(b.coreHi) + y(b.coreLo)) / 2 - 2}" class="t">Most of</text><text x="${W - R + 10}" y="${(y(b.coreHi) + y(b.coreLo)) / 2 + 11}" class="t">the skiing</text>${sl ? `<line x1="${L}" x2="${W}" y1="${y(sl.line)}" y2="${y(sl.line)}" class="lim"/><text x="${W}" y="${y(sl.line) + (y(sl.line) > H - 36 ? -5 : 13)}" text-anchor="end" class="t lt">rain line ${ft(sl.line)}</text>` : ""}</svg>`;
}
const DIR = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
function rose(w) {
  const S = 200, c = 100, ro = 72, ri = 28, pt = (a, r) => { const t = (a - 90) * Math.PI / 180; return [(c + r * Math.cos(t)).toFixed(1), (c + r * Math.sin(t)).toFixed(1)]; };
  return `<svg class="rose" viewBox="0 0 ${S} ${S}" role="img" aria-label="Summit wind ${w.top.gust} mph${w.top.from ? ` from the ${w.top.from}` : ""}. ${w.loaded.length ? `Loaded: ${w.loaded.join(", ")}. Scoured: ${w.scoured.join(", ")}.` : ""}">${DIR.map((k, j) => { const a = j * 45, [x1, y1] = pt(a - 21.5, ro), [x2, y2] = pt(a + 21.5, ro), [x3, y3] = pt(a + 21.5, ri), [x4, y4] = pt(a - 21.5, ri), [tx, ty] = pt(a, ro + 15); return `<path d="M${x1},${y1}A${ro},${ro} 0 0 1 ${x2},${y2}L${x3},${y3}A${ri},${ri} 0 0 0 ${x4},${y4}Z" class="seg${w.loaded.includes(k) ? " load" : w.scoured.includes(k) ? " scour" : ""}"/><text x="${tx}" y="${+ty + 4}" text-anchor="middle" class="t${w.loaded.includes(k) ? " b" : ""}">${k}</text>`; }).join("")}${w.top.dir != null ? (() => { const [ax, ay] = pt(w.top.dir, ro - 4), [bx, by] = pt(w.top.dir, ri + 5); const [l1, l2] = [pt(w.top.dir - 9, ri + 15), pt(w.top.dir + 9, ri + 15)]; return `<path d="M${ax},${ay}L${bx},${by}M${l1}L${bx},${by}L${l2}" class="arr"/>`; })() : ""}<text x="${c}" y="${c + 3}" text-anchor="middle" class="big">${w.top.gust}</text><text x="${c}" y="${c + 15}" text-anchor="middle" class="t">mph</text></svg>`;
}

/* ---------- A spot ---------- */
const panel = (id, h, body, cls = "") => `<section class="panel ${cls}" aria-labelledby="p-${id}"><h2 id="p-${id}">${h}</h2>${body}</section>`;
const stat = (k, v, u = "″") => `<div class="stat"><dt>${k}</dt><dd>${v}<small>${u}</small></dd></div>`;

export function spot(D, l, { now, root }) {
  const S = D.site, { i, stale } = dayIndex(D, now), d = l.days[i], w = d.wind, sl = d.snowLine, resort = l.kind === "resort", mid = l.nordic ? "on the trails" : resort ? "mid-mountain" : "mid-route", low = resort && !l.nordic ? "base" : "trailhead", L = d === l.days[0] ? l.lifts : l.lifts?.next || l.lifts;
  const elev = resort ? `${l.base.toLocaleString("en-US")} to ${l.top.toLocaleString("en-US")} ft` : `${l.trailhead ? `${l.trailhead.toLocaleString("en-US")} to ` : ""}${l.top.toLocaleString("en-US")} ft`;
  const later = l.days.slice(i), sib = D.locations.filter(x => x.region === l.region && x.id !== l.id && x.nordic === l.nordic && x.days[i].yes).sort((a, b) => b.days[i].score - a.days[i].score).slice(0, 3);
  const others = sib.length ? sib : D.locations.filter(x => x.id !== l.id && x.days[i].yes && cat(x) === cat(l)).sort((a, b) => b.days[i].score - a.days[i].score).slice(0, 3);
  const A = l.avyZone && D.avalanche?.rated ? D.avalanche : null, C = l.avyZone ? D.avalanche : null, dec = l.dec ? D.dec : null, R = i > 0 && A?.tomorrow ? A.tomorrow : A;
  const obs = (d.flags || []).find(f => f.link);

  const hours = d.hours?.some(h => h.temp != null) ? panel("day", "Through the day", `<div class="scroll" tabindex="0" role="region" aria-label="Hourly table"><table class="hours"><thead><tr><th scope="col">${vh("Measure")}</th>${d.hours.map(h => `<th scope="col">${h.h > 12 ? h.h - 12 : h.h}<small>${h.h >= 12 ? "pm" : "am"}</small></th>`).join("")}</tr></thead><tbody>
    <tr><th scope="row">Temp</th>${d.hours.map(h => `<td>${h.temp ?? "–"}°</td>`).join("")}</tr><tr><th scope="row">Gust</th>${d.hours.map(h => `<td${h.gust >= 40 ? ' class="hot"' : ""}>${h.gust ?? "–"}</td>`).join("")}</tr>${d.hours.some(h => h.rain || h.snow >= .1) ? `<tr><th scope="row">Snow</th>${d.hours.map(h => `<td>${h.rain && h.snow < .1 ? "rain" : h.snow >= .1 ? `${h.snow}″` : "0"}</td>`).join("")}</tr>` : ""}</tbody></table></div><p class="foot">Temperature ${mid}, gusts in mph at the top${d.hours.some(h => h.rain || h.snow >= .1) ? ", snow per two hours" : ". No snow in the forecast during the day"}.</p>`) : "";

  const outlook = later.length > 1 ? panel("next", "Next days", `<ul class="outlook">${later.map((x, k) => `<li><span class="od">${k === 0 ? "Today" : wd(x.date)}</span><b class="ov ${x.yes ? "y" : "n"}">${x.yes ? "YES" : "NO"}</b><span class="ow">${say(x.why)}<small>${n(x.s24)}″ snow, gusts ${x.wind.top.gust}, ${esc(x.surface.toLowerCase())}</small></span></li>`).join("")}</ul>${l.days.length > 1 ? `<p class="foot">Later days use the forecast. ${resort ? "Lift status carries over from the last reading." : A?.tomorrow ? "Avalanche danger uses the center's outlook." : "Avalanche danger carries over from the latest notice."}</p>` : ""}`) : "";

  const snow = panel("snow", "Snow", `<dl class="stats">${stat("Overnight", n(d.overnight))}${stat("3 days", n(d.s72))}${stat("7 days", n(d.s7))}${stat("Base", d.depth)}</dl>
    ${bars(l, i, l.series.snow, { unit: " inches", step: 4, label: "Daily snowfall", rain: l.series.rain })}
    <p class="foot">Inches a day at ${ft(l.bands.core)} ft${l.series.rain.some(Boolean) ? ". Dots mark rain" : ""}. Base from ${say(d.depthSource.replace(/ \((\d{4}-\d\d-\d\d)([^)]*)\)$/, (_, a, b) => `, ${md(a)}${b}`))}.${d.measured72 ? " The three-day total is how much the measured snowpack grew, which beats what the weather model shows in the bars." : ""}</p>
    ${l.measured?.length ? `<ul class="near-obs">${l.measured.map(m => `<li><b>${Math.round(m.depth * 10) / 10}″</b> measured at ${esc(m.name)}<small>${m.mi} mi away, ${md(m.date)}</small></li>`).join("")}</ul><p class="foot">Observers are mostly in the valleys. Higher ground usually holds more.</p>` : ""}`);

  const line = panel("line", "Snow line", `${profile(l, d)}<p>${!sl ? "No storm in the last week." : sl.hit === "none" ? `<b>All snow.</b> The last storm fell as snow right down to the ${low}.` : `<b>${sl.hit === "most" ? "Rained up high." : sl.hit === "lower" ? "Rain down low." : "Rain stayed low."}</b> The last storm's rain line sat near ${ft(sl.line)} ft. ${sl.pctAbove}% of the ${resort ? "mountain" : "route"} was above it.`}${d.density ? ` New snow fell ${esc(d.density)}.` : ""}</p>`);

  const wind = panel("wind", "Wind", `<div class="two">${rose(w)}<div><p><b>${w.top.gust} mph</b> gusts up top during ski hours${w.top.from ? `, from the ${w.top.from}` : ""}. They reach ${w.core.gust} ${mid}.</p>${w.loaded.length ? `<p>Three days of ${esc(w.loadFrom)} wind loaded <b>${w.loaded.join("–")}</b> and scoured <b>${w.scoured.join("–")}</b>.</p>` : ""}${resort || l.nordic ? "" : `<p class="foot">${l.skinTrack === "sheltered" ? "The skin track is sheltered until the top." : "The skin track is exposed."}</p>`}</div></div>
    ${bars(l, i, l.series.gustTop, { unit: " mph", step: 20, line: l.nordic ? D.rules.tourCoreGustNo : resort ? D.rules.resortUpperHoldGust : D.rules.tourExposedGust, lineLabel: l.nordic ? "blowing hard" : resort ? "upper lifts hold" : "too windy if exposed", label: "Peak summit gusts in ski hours" })}`);

  const surface = panel("surf", "Surface", `<p class="call">${esc(d.surface)}</p><p>${say(d.surfWhy)}</p>${temps(l, i)}<p class="foot">Highs and lows at ${ft(l.bands.core)} ft, °F.</p>`);

  const names = Object.entries(L?.lifts || {}).sort((a, b) => (b[1] === "open") - (a[1] === "open"));
  const lifts = resort ? panel("lifts", l.nordic ? "Trails" : "Lifts and terrain", l.nordic ? `<p class="call">${L?.manualOpen ? (L.assume ? "Closed today" : `Open${L.trailsOpen ? `, ${L.trailsOpen}${L.trailsTotal ? ` of ${L.trailsTotal}` : ""} trails` : ""}`) : L?.manualOpen === false ? "Not open" : "Not checked"}</p>${L?.kmGroomed ? `<p>${L.kmGroomed} km groomed.</p>` : ""}${L?.note ? `<p>${esc(L.note)}</p>` : ""}${L?.manualOpen == null ? `<p>The site can't read this center's trail report.${l.site ? ` <a href="${esc(l.site)}">Check it here</a> before you drive.` : ""}</p>` : `<p class="foot">Source: ${esc(L?.source || "the center")}.</p>`}` : `<dl class="stats">${stat("Lifts", L?.liftsOpen ?? "–", L?.liftsTotal ? `/${L.liftsTotal}` : "")}${stat("Terrain", L?.terrainPct ?? "–", L?.terrainPct != null ? "%" : "")}${L?.liftsHold ? stat("On hold", L.liftsHold, "") : ""}</dl>
    ${L?.unconfirmed ? `<p class="alert">${L.unconfirmed === "scheduled" ? "These lifts are scheduled, not confirmed open." : `Last confirmed ${esc(L.unconfirmed)}. The board fills in around 9 am.`}</p>` : ""}${L?.surfaceReport ? `<p>The hill reports <b>${esc(L.surfaceReport.toLowerCase())}</b>.</p>` : ""}${names.length ? `<details><summary>Every lift</summary><ul class="lifts">${names.map(([k, v]) => `<li><span class="dot ${esc(v)}"></span>${esc(k)}<small>${esc(v.replace(/_/g, " "))}</small></li>`).join("")}</ul></details>` : ""}${L?.note ? `<p class="foot">${esc(L.note)}</p>` : ""}<p class="foot">Source: ${esc(L?.source || "none")}.</p>`) : "";

  const avy = l.kind === "tour" ? panel("avy", "Avalanche", `${obs ? `<p class="alert">Avalanche reported nearby in the last 3 days. <a href="${esc(obs.link)}">See the observation</a></p>` : ""}${R ? `${A.outlook ? `<p class="alert">Today's forecast isn't out yet. This is the center's outlook from its last one.</p>` : ""}<ul class="bands">${[["atl", "Above treeline"], ["ntl", "Near treeline"], ["btl", "Below treeline"]].map(([k, t]) => `<li class="d${R[k] || 0}"><i></i><span>${t}${k === d.band ? "<small>this route tops out here</small>" : ""}</span><b>${R[k] ? DNAME[R[k]] : "No rating"}</b></li>`).join("")}</ul>${(A.problems || []).map(p => `<details><summary>${esc(p.name)}${p.where ? `<small>${esc(p.where)}</small>` : ""}</summary><p>${esc(p.detail)}</p></details>`).join("")}<p><a href="${esc(A.link)}">Read the full forecast</a></p>`
    : `${dec?.advisory && l.dec === "highpeaks" ? `<p class="alert">${esc(dec.advisory)}</p>` : ""}${dec?.avalanche?.level && l.dec === "highpeaks" ? `<p class="call">${DNAME[dec.avalanche.level]}</p><p>${esc(dec.avalanche.text)}</p><p class="foot">DEC notice, ${md(dec.date)}. DEC posts about weekly, so things may have changed.</p>` : ""}<p>${C ? `${esc(S.avalancheName.replace(/^./, c => c.toUpperCase()))} covers this area but has no current rating${C.published ? `. Its last post was ${md(C.published.slice(0, 10))}` : ""}.` : "No avalanche center covers this area."} The site checks the weather for red flags instead. That's not a forecast.</p>${w.loaded.length ? `<p>Wind has loaded <b>${w.loaded.join("–")}</b> slopes.</p>` : ""}${C || l.dec ? `<p class="links">${C ? `<a href="${esc(C.link)}">Avalanche center</a>` : ""}${l.dec ? `<a href="https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry/backcountry-information-for-adirondack-park">DEC trail notices</a><a href="https://www.adkavy.org/observations">Skier observations</a>` : ""}</p>` : ""}`}`) : "";

  const roads = l.routes.length ? panel("road", "Getting there", `<ul class="roads">${l.routes.map(r => { const s = D.roads?.[String(r).match(/\d+/)?.[0]], tr = d.trace.find(t => t.t.startsWith(`${r} is closed, but`)), blocked = s?.status === "CLOSED" && !tr, c = tr ? s.chains : s, nv = /^NV/.test(r); const [cls, t] = !D.roads || nv ? ["", "Not checked"] : blocked ? ["bad", "Closed"] : /^R[1-3]/.test(c?.status || "") ? ["warn", `Chains, ${c.status}`] : ["ok", "Open"]; return `<li><span class="shield">${esc(r)}</span><b class="${cls}">${t}</b><small>${tr ? esc(tr.d) : s?.where && cls && cls !== "ok" ? `near ${esc(s.where)}` : ""}</small></li>`; }).join("")}</ul><p class="foot">R1: chains or snow tires. R2: chains unless you have 4WD and snow tires. R3: chains on everything.</p>`) : "";

  const trace = panel("why", "How the call was made", `<ul class="trace">${d.trace.map(x => `<li class="${x.s}"><i aria-hidden="true">${x.s === "ok" ? "✓" : x.s === "bad" ? "✕" : "!"}</i><span>${vh(x.s === "ok" ? "Pass: " : x.s === "bad" ? "Fail: " : "Note: ")}${say(x.t)}<small>${say(x.d)}</small></span></li>`).join("")}</ul>`);

  const H = Object.entries(l.history || {}).sort(([a], [b]) => a < b ? -1 : 1), season = H.length >= 3 ? panel("log", "Season so far", `<p><b>In ${H.filter(h => h[1]).length} of ${H.length} days</b> since ${md(H[0][0])}.</p><ol class="season">${H.slice(-60).map(([a, b]) => `<li class="${b ? "y" : "n"}">${vh(`${md(a)}: ${b ? "yes" : "no"}`)}</li>`).join("")}</ol>`) : "";
  return `<nav class="crumb" aria-label="Back"><a class="back" href="${root || "./"}">← ${esc(S.all)}</a><button type="button" class="share" id="share" hidden>Share</button></nav>
  <main id="main" tabindex="-1"><header class="d-head"><div><p class="label">${l.nordic ? (resort ? "Nordic center" : "Nordic trail, not groomed") : resort ? "Resort" : "Touring"}, ${esc(D.regions.find(r => r.id === l.region)?.name)}</p><h1>${esc(l.name)}</h1><p class="sub">${elev}${l.note ? `. ${esc(l.note)}.` : ""}</p></div><p class="badge ${d.yes ? "yes" : "no"}">${vh("Today: ")}${d.yes ? "YES" : "NO"}</p></header>
  <div class="lede"><p class="report">${say(d.report)}</p>${d.qual && d.qual !== "Go." ? `<p class="qual">${say(d.qual.replace(/^Go\. /, ""))}</p>` : ""}${pills(d.flags, 6)}<p class="when${stale ? " old" : ""}">${stale ? "This call is out of date. " : i > 0 ? "From last night's forecast. " : ""}Updated <time datetime="${D.generatedAt}">${ago(D.generatedAt, now)}</time></p></div>
  <div class="panels">${hours}${outlook}${snow}${avy}${lifts}${wind}${line}${surface}${roads}${trace}${season}</div>
  ${others.length ? `<section class="bets also" aria-labelledby="also-h"><h2 id="also-h">${sib.length ? "Also in nearby" : d.yes ? "Also in" : "What's in instead"}</h2><ol>${others.map(x => bet(x, x.days[i], root)).join("")}</ol></section>` : ""}</main>
  ${footer(D, root)}`;
}

/* ---------- How it works ---------- */
export function how(D, { now, root }) {
  const S = D.site, r = D.rules, hasDec = !!D.dec;
  return `<nav class="crumb" aria-label="Back"><a class="back" href="${root}">← ${esc(S.all)}</a></nav><main id="main" tabindex="-1" class="prose"><h1>How it works</h1>
  <p class="report">One question per spot: is it worth going today? The site reads public data, runs the same checks on every spot, and shows its work on each page.</p>
  <h2>A resort is a YES when</h2><ul><li>At least ${r.minLifts} lifts or ${r.minTerrainPct}% of the terrain is running. Small hills need one lift.</li><li>There's a ${r.resortMinBase}″ base, or enough open terrain to prove the cover.</li><li>Mid-mountain gusts stay under ${r.resortWindNo} mph. Above ${r.resortUpperHoldGust} at the top, expect holds.</li><li>The surface isn't rain crust, slush, bare or refrozen.</li></ul>
  <h2>A tour is a YES when</h2><ul><li>There's enough snow: ${r.tourMinBase}″ for slides and summits, less for roads and trails.</li><li>The skin track isn't getting blasted. ${r.tourExposedGust} mph on exposed routes is a NO.</li><li>Avalanche danger is Considerable or lower. At Considerable, the call is to keep it low-angle or do a snow test on the hill before you commit. High and Extreme are a NO.</li><li>The approach is open.</li></ul>
  <h2>A Nordic spot is a YES when</h2><ul><li>There's enough snow for the trails. Groomed centers need less than ungroomed ones.</li><li>A groomed center is open, going by its own trail report. Where the site can't read one, the call is on snow and weather alone and the page says so.</li><li>It isn't blowing hard, and the surface isn't crust, slush or ice.</li></ul>
  <h2>When there's no avalanche rating</h2><p>The site checks the weather for red flags: ${r.stormLoad}″ or more in three days, ${r.windLoad}″ with ${r.windLoadGust} mph gusts, or rain and thaw up high. Any of those makes avalanche terrain a NO. It's a rule of thumb, not a forecast.${hasDec ? " DEC's weekly notice is read too, and a request to stay out of the backcountry is a NO for remote tours." : ""}</p>
  <h2>Best bets</h2><p>Of the spots that are in, the ones with the most new snow, the softest surface, the most open terrain and the least wind. Warnings cost points.</p>
  <h2>Today's sources</h2><ul class="sources">${(D.sources || []).map(s => `<li class="${s.ok ? "ok" : "bad"}"><b>${s.link ? `<a href="${esc(s.link)}">${esc(s.name)}</a>` : esc(s.name)}</b><small>${esc(s.note || (s.ok ? "Loaded" : "Didn't load"))}</small></li>`).join("")}</ul><p class="foot">Last run ${stamp(D.generatedAt, S.timezone)}.</p>${notes(D)}
  <h2>What it can't see</h2><ul>${S.limits.map(x => `<li>${esc(x)}</li>`).join("")}<li>Updates run several times a day, not live. If a page is hours old, it says so.</li></ul></main>${footer(D, root)}`;
}
export const notFound = (D, { root }) => `<header class="hero"><div class="post">${brand(D.site, root, true)}<p class="arrow sign"><b>404</b> off trail</p></div></header><main id="main" tabindex="-1" class="prose"><p class="report">There's nothing down this one. <a href="${root}">Back to the calls</a></p></main>${footer(D, root)}`;
