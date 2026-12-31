// Saves candidate source pages so parsers can be built against real markup.
// Every request uses the site's own honest user agent, once, and records what robots.txt says.
import { mkdir, writeFile } from "node:fs/promises";
import { get } from "../src/http.js";

const PAGES = {
  "dec-main": "https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry",
  "dec-highpeaks": "https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry/high-peaks",
  "whiteface": "https://whiteface.com/mountain/conditions/",
  "gore": "https://goremountain.com/mountain/conditions/",
  "iskiny-catskills": "https://www.iskiny.com/snow-reports/catskills-region",
  "iskiny-all": "https://www.iskiny.com/snow-reports",
  "skivermont": "https://skivermont.com/conditions",
  "jiminy": "https://www.jiminypeak.com/the-mountain/mountain-info/snow-report",
  "jiminy-home": "https://www.jiminypeak.com/",
  "bousquet-home": "https://bousquetmountain.com/",
  "berkshireeast-home": "https://berkshireeast.com/",
  "catamount-home": "https://catamountski.com/",
  "butternut-home": "https://skibutternut.com/"
};
await mkdir("snapshots", { recursive: true });
for (const h of [...new Set(Object.values(PAGES).map(u => new URL(u).origin))]) {
  try { const r = await get(`${h}/robots.txt`, { type: "html", retries: 0 }); const star = r.split(/user-agent:/i).filter(b => /^\s*\*/.test(b)).join(" ").replace(/\s+/g, " ").slice(0, 300); console.log(`robots ${h}: ${star || "no * rules"}`); }
  catch (e) { console.log(`robots ${h}: ${e.message.slice(0, 90)}`); }
}
for (const [id, url] of Object.entries(PAGES)) {
  try {
    const body = await get(url, { type: "html", retries: 0, timeoutMs: 30000 });
    await writeFile(`snapshots/${id}.html`, body);
    const links = [...new Set([...body.matchAll(/href="([^"#]+)"/gi)].map(m => m[1]).filter(l => /condition|snow-?report|region|high-peaks|trail-?(status|report)|lifts/i.test(l)))].slice(0, 14);
    console.log(`saved ${id} (${body.length}) links: ${links.join(" ")}`);
  } catch (e) { console.log(`FAILED ${id}: ${e.message}`); }
}
