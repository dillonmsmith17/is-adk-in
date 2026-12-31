// Keeps the pre-rendered page honest: refreshes the data, rolls the day over at midnight, and runs the filters.
import * as R from "./render.js";
const body = document.body, app = document.getElementById("app"), root = body.dataset.root, view = body.dataset.view, $ = id => document.getElementById(id);
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* private window */ } } };
let data = null, drawn = body.dataset.built, checked = 0;

// Old links looked like #gothics.
const oldLink = () => { if (view === "home" && /^#[a-z0-9-]+$/.test(location.hash) && !["#main", "#near"].includes(location.hash)) fetch(`${root}spot/${location.hash.slice(1)}/`, { method: "HEAD" }).then(r => { if (r.ok) location.replace(`${root}spot/${location.hash.slice(1)}/`); }).catch(() => {}); };
oldLink(); addEventListener("hashchange", oldLink);

const state = { kind: store.get("kind") || "all", only: store.get("only") === "1", near: store.get("near") === "1" || location.hash === "#near", view: store.get("view") || "list", sel: null };
if (!["all", "resort", "tour", "nordic"].includes(state.kind)) state.kind = "all";
const filtered = () => state.kind !== "all" || state.only || state.near || state.view !== "list";

function draw(focus) {
  if (!data) return;
  if (state.near && !data.site.near) state.near = false;
  const now = new Date(), opts = { now, root };
  if (view === "home") app.innerHTML = R.home(data, { ...opts, ...state });
  else if (view === "spot") { const l = data.locations.find(x => x.id === body.dataset.id); if (!l) return; app.innerHTML = R.spot(data, l, opts); document.title = `${l.name}: ${l.days[R.dayIndex(data, now).i].yes ? "YES" : "NO"} · ${data.site.name}`; }
  else if (view === "how") app.innerHTML = R.how(data, opts);
  drawn = data.generatedAt; if (focus) $(focus)?.focus(); share();
}
async function load() {
  checked = Date.now();
  try { const r = await fetch(`${root}data.json`, { cache: "no-cache" }); if (!r.ok) throw 0; data = await r.json(); }
  catch { document.querySelectorAll(".when").forEach(e => { if (!/offline/i.test(e.textContent)) e.append(" You're offline, so this is the last copy."); }); return; }
  // Leave the page alone when nothing would change.
  if (data.generatedAt !== drawn || filtered() || R.dayIndex(data, new Date()).i > 0 || R.dayIndex(data, new Date()).stale) draw();
}
function share() {
  const b = $("share"); if (!b || !(navigator.share || navigator.clipboard)) return;
  b.hidden = false;
  b.onclick = async () => { const text = document.querySelector(".report")?.textContent; try { if (navigator.share) await navigator.share({ title: document.title, text, url: location.href }); else { await navigator.clipboard.writeText(location.href); b.textContent = "Link copied"; setTimeout(() => { b.textContent = "Share"; }, 1800); } } catch { /* cancelled */ } };
}
app.addEventListener("click", e => {
  const chip = e.target.closest(".chip");
  if (chip) {
    const k = chip.id.slice(2);
    if (k === "in") store.set("only", (state.only = !state.only) ? "1" : ""); else if (k === "near") { store.set("near", (state.near = !state.near) ? "1" : ""); if (location.hash === "#near") history.replaceState(null, "", location.pathname); }
    else if (k === "map") store.set("view", (state.view = state.view === "map" ? "list" : "map") === "map" ? "map" : ""); else store.set("kind", (state.kind = k) === "all" ? "" : k);
    return data ? draw(chip.id) : load().then(() => draw(chip.id));
  }
  const m = e.target.closest("#map");
  if (m && data) { // markers are small, so pick the closest one to the tap
    const b = m.getBoundingClientRect(), v = m.viewBox.baseVal, x = (e.clientX - b.left) / b.width * v.width, y = (e.clientY - b.top) / b.height * v.height;
    const pin = [...m.querySelectorAll(".pin")].map(p => [Math.hypot(p.x.baseVal.value + 4 - x, p.y.baseVal.value + 4 - y), p.dataset.id]).sort((a, c) => a[0] - c[0])[0];
    if (pin && pin[0] < 40) { state.sel = pin[1]; draw(); }
  }
});
setInterval(() => { document.querySelectorAll("time[datetime]").forEach(t => { t.textContent = R.ago(t.getAttribute("datetime"), new Date()); }); if (Date.now() - checked > 15 * 60000 && !document.hidden) load(); }, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - checked > 5 * 60000) load(); });
addEventListener("online", load);
share(); if (view !== "404") load();
if ("serviceWorker" in navigator) navigator.serviceWorker.register(`${root}sw.js`).catch(() => {});
