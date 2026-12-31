// Saves candidate source pages so parsers can be built against real markup.
// Every request uses the site's own honest user agent, once, and records what robots.txt says.
import { mkdir, writeFile } from "node:fs/promises";
import { get } from "../src/http.js";

const PAGES = {
  "dec-main": "https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry",
  "dec-info": "https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry/backcountry-information-for-adirondack-park",
  "iskiny-catskills": "https://www.iskiny.com/snow-reports/catskills-region",
  "iskiny-adirondacks": "https://www.iskiny.com/snow-reports/adirondacks-region",
  "iskiny-hudson": "https://www.iskiny.com/mountains/snow-reports/hudson-valley-region",
  "iskiny-central": "https://www.iskiny.com/mountains/snow-reports/central-ny-region",
  "skivermont": "https://skivermont.com/conditions",
  "jiminy": "https://www.jiminypeak.com/the-mountain/mountain-information/snow-report/",
  "bousquet": "https://bousquetmountain.com/lift-trail-status/",
  "berkshireeast": "https://berkshireeast.com/winter/mountain-conditions",
  "catamount": "https://catamountski.com/winter/the-mountain/mountain-conditions",
  "butternut": "https://skibutternut.com/the-mountain/trails-conditions/condition-report"
};
await mkdir("snapshots", { recursive: true });
for (const [id, url] of Object.entries(PAGES)) {
  try {
    const body = await get(url, { type: "html", retries: 0, timeoutMs: 30000 });
    await writeFile(`snapshots/${id}.html`, body);
    const links = [...new Set([...body.matchAll(/href="([^"#]+)"/gi)].map(m => m[1]).filter(l => /condition|snow-?report|region|high-peaks|trail-?(status|report)|lifts/i.test(l)))].slice(0, 14);
    console.log(`saved ${id} (${body.length}) links: ${links.join(" ")}`);
  } catch (e) { console.log(`FAILED ${id}: ${e.message}`); }
}
