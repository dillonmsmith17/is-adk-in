// Discovery for the Adirondack sites: crawl each home page for conditions links and save those pages.
import { mkdir, writeFile } from "node:fs/promises";
import { get } from "../src/http.js";

const HOMES = {
  "whiteface": "https://whiteface.com/",
  "gore": "https://goremountain.com/",
  "west": "https://westmtn.net/",
  "titus": "https://titusmountain.com/",
  "oak": "https://oakmountainski.com/",
  "mccauley": "https://mccauleyny.com/",
  "pisgah": "https://mtpisgah.org/"
};
const DIRECT = {
  "iskiny": "https://www.iskiny.com/snow-reports/adirondacks-region",
  "dec-backcountry": "https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry/backcountry-information-for-adirondack-park",
  "dec-highpeaks": "https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry/high-peaks-region",
  "openmeteo-snowdepth": "https://api.open-meteo.com/v1/forecast?latitude=44.18&longitude=-73.96&elevation=800&hourly=snow_depth,snowfall&timezone=America%2FNew_York&past_days=2&forecast_days=1"
};
const PAGE_RX = /lift|condition|snow-?report|mountain-?report|terrain|status|grooming|trail-?report/i;
await mkdir("snapshots", { recursive: true });
const save = async (name, url, browser = true) => {
  try {
    const body = await get(url, { type: "html", browser, retries: 0, timeoutMs: 30000 });
    await writeFile(`snapshots/${name}`, body);
    console.log(`saved ${name} (${body.length} bytes) ${url}`);
    return body;
  } catch (e) { console.log(`FAILED ${name} ${url}: ${e.message}`); return null; }
};
for (const [id, url] of Object.entries(DIRECT)) await save(`${id}.${id.startsWith("openmeteo") ? "json" : "html"}`, url, !id.startsWith("openmeteo"));
for (const [id, home] of Object.entries(HOMES)) {
  const html = await save(`${id}-home.html`, home);
  if (!html) continue;
  const host = new URL(home).host.replace(/^www\./, "");
  const links = [...new Set([...html.matchAll(/href="([^"#]+)"/gi)].map(m => { try { return new URL(m[1], home).href; } catch { return null; } }).filter(Boolean))]
    .filter(l => l.includes(host) && PAGE_RX.test(new URL(l).pathname)).slice(0, 5);
  console.log(`  ${id} candidates: ${links.join("  ") || "none"}`);
  for (const [i, l] of links.entries()) await save(`${id}-${i}.html`, l);
}
