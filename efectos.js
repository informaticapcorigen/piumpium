/* ============================================================================
 * efectos.js — Efectos de sonido grabados (ElevenLabs) de las animaciones
 * ----------------------------------------------------------------------------
 * efecto('dardo') reproduce assets/sfx/dardo.mp3 por el mismo AudioContext que
 * las voces y la música. Si el archivo aún no está cargado (o no existe), suena
 * el efecto sintetizado de siempre, así nunca se queda en silencio.
 * La lista sale de efectos.json; se generan con tools/generar_efectos.py.
 * ========================================================================== */
import { getCtx } from './voz.js';
const BASE = new URL('assets/sfx/', import.meta.url).href;
const buffers = new Map(), sinArchivo = new Set(), cargando = new Map();

async function cargar(id) {
  if (buffers.has(id)) return buffers.get(id);
  if (sinArchivo.has(id)) return null;
  if (cargando.has(id)) return cargando.get(id);
  const c = getCtx(); if (!c) return null;
  const p = (async () => {
    try {
      const r = await fetch(BASE + id + '.mp3');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const datos = await r.arrayBuffer();
      const b = await new Promise((ok, ko) => { const q = c.decodeAudioData(datos, ok, ko); if (q && q.catch) q.catch(ko); });
      buffers.set(id, b); return b;
    } catch { sinArchivo.add(id); return null; } finally { cargando.delete(id); }
  })();
  cargando.set(id, p);
  return p;
}

/** Suena el efecto; devuelve false si no había grabación lista (para usar el sintetizado). */
export function efecto(id, vol = 0.8) {
  const b = buffers.get(id);
  if (!b) { cargar(id); return false; }
  const c = getCtx(); if (!c) return false;
  try {
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = b; g.gain.value = vol;
    s.connect(g).connect(c.destination); s.start();
    return true;
  } catch { return false; }
}

export async function precargarEfectos() {
  try {
    const lista = Object.keys(await (await fetch(new URL('efectos.json', import.meta.url).href)).json());
    for (const id of lista) { await cargar(id); await new Promise((r) => setTimeout(r, 20)); }
  } catch { /* sin lista: se cargan al vuelo */ }
}
