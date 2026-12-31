// Saves candidate source pages so parsers can be built against real markup.
// Every request uses the site's own honest user agent, once, and records what robots.txt says.
import { mkdir, writeFile } from "node:fs/promises";
import { get } from "../src/http.js";

const PAGES = {
  "jiminy-robots": "https://api.jiminypeak.com/robots.txt",
  "jiminy-api": "https://api.jiminypeak.com/api/SnowReport",
  "jiminy-js": "https://www.jiminypeak.com/wp-content/themes/jpmr2025/assets/js/snow-report-page.js"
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
