// The two sites share everything except config/, site/theme.css, site/assets/ and README.md.
//   npm run sync -- ../is-tahoe-in    copies the shared files to a sister checkout and stamps both with core.lock
// test/core.test.js fails if a shared file is edited without re-syncing, so the sites can't quietly drift apart.
import { readFile, writeFile, readdir, mkdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
export const SHARED = ["src", "scripts", "test", "site/app.js", "site/render.js", "site/base.css", "site/sw.js", "package.json", ".github/workflows/update.yml"];
export async function files(root) {
  const out = [], walk = async p => { let e; try { e = await readdir(new URL(p + "/", root), { withFileTypes: true }); } catch { out.push(p); return; } for (const x of e) x.isDirectory() ? await walk(`${p}/${x.name}`) : out.push(`${p}/${x.name}`); };
  for (const p of SHARED) await walk(p);
  return out.sort();
}
export async function digest(root) { const h = createHash("sha256"); for (const f of await files(root)) { h.update(f); h.update(await readFile(new URL(f, root))); } return h.digest("hex"); }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = new URL("../", import.meta.url), there = process.argv[2] && pathToFileURL(resolve(process.argv[2]) + "/");
  const regions = async r => { const id = JSON.parse(await readFile(new URL("config/region.json", r), "utf8")).id; for (const f of ["locations.json", "region.json"]) { await mkdir(new URL(`test/regions/${id}/`, here), { recursive: true }); await writeFile(new URL(`test/regions/${id}/${f}`, here), await readFile(new URL(`config/${f}`, r))); } };
  await regions(here); if (there) await regions(there);
  if (there) {
    for (const f of await files(there)) await rm(new URL(f, there), { force: true });
    for (const f of await files(here)) { await mkdir(new URL(".", new URL(f, there)), { recursive: true }); await writeFile(new URL(f, there), await readFile(new URL(f, here))); }
    await writeFile(new URL("core.lock", there), await digest(there) + "\n");
  }
  await writeFile(new URL("core.lock", here), await digest(here) + "\n");
  console.log(`Synced ${(await files(here)).length} shared files${there ? ` to ${process.argv[2]}` : ""}.`);
}
