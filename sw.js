// Abre na hora com a cópia salva e atualiza em segundo plano (a versão nova aparece na abertura seguinte)
const CACHE = "north-v17";
const ARQUIVOS = ["/", "/index.html", "/style.css", "/app.js", "/config.js", "/manifest.webmanifest", "/icon-192.png?v=6", "/apple-touch-icon.png?v=6"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS))); });
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const chave = e.request.mode === "navigate" ? "/" : e.request;
  e.respondWith(caches.open(CACHE).then(async c => {
    const salvo = await c.match(chave, {ignoreSearch: e.request.mode === "navigate"});
    const rede = fetch(e.request).then(r => { if (r.ok) c.put(chave, r.clone()); return r; });
    if (salvo){ e.waitUntil(rede.catch(() => {})); return salvo; }
    return rede;
  }));
});
