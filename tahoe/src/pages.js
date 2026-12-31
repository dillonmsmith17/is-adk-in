// Writes public/: the same render.js the browser uses draws every page here first, so pages work without
// JavaScript, load fast, and have a real title and description when someone shares one.
import { readFile, writeFile, mkdir, cp, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import * as R from "../site/render.js";

export async function writeSite(data, root) {
  const out = new URL("public/", root), src = p => new URL(p, root), put = async (p, s) => { const u = new URL(p, out); await mkdir(new URL(".", u), { recursive: true }); await writeFile(u, s); };
  await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
  const map = JSON.parse(await readFile(src("config/map.json"), "utf8"));
  const files = ["app.js", "render.js", "base.css", "theme.css"], text = {};
  for (const f of files) text[f] = await readFile(src(`site/${f}`), "utf8");
  const v = createHash("sha256").update(Object.values(text).join("")).digest("hex").slice(0, 8);
  text["app.js"] = text["app.js"].replace('"./render.js"', `"./render.js?v=${v}"`);
  for (const f of files) await put(f, text[f]);
  await cp(src("site/assets/"), new URL("assets/", out), { recursive: true });
  await put("sw.js", (await readFile(src("site/sw.js"), "utf8")).replace("__V__", v));
  await put("data.json", JSON.stringify({ ...data, map: { ...map, _notes: undefined } }));
  const D = { ...data, map }, S = data.site, now = new Date(data.generatedAt), page = (o) => R.shell({ data: D, v, ...o });
  await put("index.html", page({ root: "", title: S.name, desc: S.description, path: "", body: R.home(D, { now, root: "" }), view: "home" }));
  for (const l of data.locations) await put(`spot/${l.id}/index.html`, page({ root: "../../", title: `${l.name}: ${l.days[0].yes ? "YES" : "NO"} · ${S.name}`, desc: l.days[0].report, path: `spot/${l.id}/`, body: R.spot(D, l, { now, root: "../../" }), view: "spot", id: l.id }));
  await put("how/index.html", page({ root: "../", title: `How it works · ${S.name}`, desc: `What makes a spot a YES on ${S.name}, where the numbers come from, and what they can't see.`, path: "how/", body: R.how(D, { now, root: "../" }), view: "how" }));
  await put("404.html", page({ root: new URL(S.url).pathname, title: `Off trail · ${S.name}`, desc: S.description, path: "404.html", body: R.notFound(D, { root: new URL(S.url).pathname }), view: "404" }));
  await put("manifest.webmanifest", JSON.stringify({ name: S.name, short_name: S.name.replace("?", ""), description: S.description, start_url: ".", scope: ".", display: "standalone", background_color: S.themeColor[0], theme_color: S.themeColor[0], icons: [{ src: "assets/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "assets/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" }, { src: "assets/icon-mask.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] }));
  await put("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${S.url}sitemap.xml\n`);
  await put("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${["", "how/", ...data.locations.map(l => `spot/${l.id}/`)].map(p => `<url><loc>${S.url}${p}</loc><lastmod>${data.generatedAt}</lastmod></url>`).join("")}</urlset>\n`);
  await put(".nojekyll", "");
}
