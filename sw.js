/* ============================================================================
 * sw.js — Service worker de PiumPium: permite jugar sin conexión.
 *
 * - Al instalarse guarda todo el juego (código, ilustraciones, voces y música).
 *   La lista de ilustraciones y voces se lee de assets/img/lista.json y voces.json,
 *   así que no hay que tocar este archivo al añadir o cambiar archivos.
 * - Código (HTML, JS, CSS, JSON): primero la red, para tener siempre la última
 *   versión; sin conexión, lo guardado.
 * - Ilustraciones y audio: primero lo guardado (rápido) y se refresca por detrás.
 * - Lo de otros dominios (Firebase) no pasa por aquí: sin conexión, las salas
 *   online se desactivan solas.
 * ========================================================================== */
// Cambiar el número al añadir voces o ilustraciones: así los móviles ya instalados las guardan también
const CACHE = 'piumpium-v10';
const NUCLEO = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'app.js', 'game-rules.js', 'bot.js', 'network.js', 'firebase-config.js', 'almacen.js', 'voz.js', 'musica.js', 'anim.js', 'efectos.js', 'modo3d.js', 'vendor/three.module.min.js', 'vendor/GLTFLoader.js', 'vendor/BufferGeometryUtils.js', 'vendor/SkeletonUtils.js', 'assets/3d/vaquero.glb',
  'voces.json', 'efectos.json','assets/img/lista.json', 'assets/audio/menu.mp3', 'assets/audio/partida.mp3',
  'assets/icono-192.png', 'assets/icono-512.png', 'assets/icono-180.png',
];

async function listaCompleta() {
  const extra = [];
  try { (await (await fetch('assets/img/lista.json', { cache: 'no-cache' })).json()).forEach((k) => extra.push(`assets/img/${k}.png`)); } catch { /* sin lista */ }
  try { Object.keys(await (await fetch('voces.json', { cache: 'no-cache' })).json()).forEach((k) => extra.push(`assets/voces/${k}.mp3`)); } catch { /* sin voces */ }
  try { Object.keys(await (await fetch('efectos.json', { cache: 'no-cache' })).json()).forEach((k) => extra.push(`assets/sfx/${k}.mp3`)); } catch { /* sin efectos */ }
  return NUCLEO.concat(extra);
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // Uno a uno: si falla un archivo suelto no se pierde todo lo demás
    await Promise.all((await listaCompleta()).map((u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? c.put(u, r) : null)).catch(() => null)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const esRecurso = (p) => /\.(png|jpe?g|webp|mp3)$/i.test(p);

/** El <audio> pide trozos (Range); desde la caché hay que responder con 206 o Safari no lo reproduce. */
async function conRango(req, resp) {
  const rango = req.headers.get('range');
  if (!rango || !resp || resp.status !== 200) return resp;
  const m = /bytes=(\d*)-(\d*)/.exec(rango);
  if (!m) return resp;
  const datos = await resp.arrayBuffer();
  const total = datos.byteLength;
  const ini = m[1] ? +m[1] : Math.max(0, total - +m[2]);
  const fin = m[1] && m[2] ? Math.min(+m[2], total - 1) : total - 1;
  return new Response(datos.slice(ini, fin + 1), {
    status: 206,
    headers: { 'Content-Type': resp.headers.get('Content-Type') || 'audio/mpeg', 'Content-Range': `bytes ${ini}-${fin}/${total}`, 'Content-Length': String(fin - ini + 1), 'Accept-Ranges': 'bytes' },
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Clave sin parámetros (?sala=ABCD comparte la misma página)
  const clave = req.mode === 'navigate' ? new URL('./', self.location).href : url.origin + url.pathname;

  if (esRecurso(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const guardado = await c.match(clave);
      const red = fetch(clave).then((r) => { if (r.ok && r.status === 200) c.put(clave, r.clone()); return r; }).catch(() => null);
      if (guardado) { e.waitUntil(red); return conRango(req, guardado); }
      const r = await red;
      return r ? conRango(req, r) : Response.error();
    })());
    return;
  }

  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(req.mode === 'navigate' ? req : clave, { cache: 'no-cache' });
      if (r.ok) c.put(clave, r.clone());
      return r;
    } catch {
      return (await c.match(clave)) || (await c.match(new URL('./', self.location).href)) || Response.error();
    }
  })());
});
