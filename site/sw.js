// Works at the trailhead with no signal: pages and data come from the network when there is one, and from the
// last copy when there isn't. Pages always show how old they are.
const V = "__V__", SHELL = `shell-${V}`, PAGES = `pages-${V}`;
const base = new URL("./", self.location);
self.addEventListener("install", e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll([`base.css?v=${V}`, `theme.css?v=${V}`, `app.js?v=${V}`, `render.js?v=${V}`, "assets/display.woff2", "assets/body.woff2", "assets/icon.svg"].map(p => new URL(p, base)))).then(() => caches.open(PAGES)).then(c => c.addAll([new URL("./", base), new URL("data.json", base)])).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== PAGES && /^(shell|pages)/.test(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !u.pathname.startsWith(base.pathname)) return;
  if (u.searchParams.has("v") || u.pathname.includes("/assets/")) { e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(f => { if (f.ok) { const c = f.clone(); caches.open(SHELL).then(x => x.put(e.request, c)); } return f; }))); return; }
  const net = fetch(e.request).then(f => { if (f.ok) { const c = f.clone(); caches.open(PAGES).then(x => x.put(u.origin + u.pathname, c)); } return f; });
  const saved = () => caches.match(u.origin + u.pathname), slow = new Promise(r => setTimeout(r, 4000)).then(saved);
  e.respondWith(Promise.race([net, slow.then(r => r || net)]).catch(() => saved().then(r => r || (e.request.mode === "navigate" ? caches.match(new URL("./", base)) : Response.error()))));
});
