/* ============================================================================
 * voz.js — Locución del juego (narrador y forajido)
 * ----------------------------------------------------------------------------
 * decir('disparo') reproduce assets/voces/disparo.mp3 con Web Audio (no se
 * bloquea en iPhone y se mezcla con los efectos). Nunca suenan dos a la vez:
 * como mucho espera UNA frase, según su importancia, y caduca si llega tarde.
 * Los archivos se generan con tools/generar_voces.py (ElevenLabs).
 * ========================================================================== */
import { leerLS, guardarLS } from './almacen.js';
const BASE = new URL('assets/voces/', import.meta.url).href;

let ctx = null;
/** AudioContext compartido por voces y música (musica.js). */
export function getCtx() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; } }
  if (ctx && ctx.state === 'suspended') ctx.resume();
  return ctx;
}
document.addEventListener('pointerdown', () => getCtx(), { passive: true });

let activa = leerLS('fdo_voz') !== '0';
let espera = null, hablando = false, fuente = null, tanda = 0;
const buffers = new Map(), sinArchivo = new Set();

export const vozActiva = () => activa;
let avisar = () => {};
/** fn(true) al empezar a hablar y fn(false) al callar (para bajar la música). */
export function alHablar(fn) { avisar = fn; }
export function activarVoz(v) {
  activa = !!v;
  guardarLS('fdo_voz', activa ? '1' : '0');
  if (!activa) { espera = null; if (fuente) { try { fuente.stop(); } catch { /* ya parada */ } } tanda++; hablando = false; avisar(false); }
}

/** 3 momentos clave, 2 acciones importantes, 1 ambiente (solo suena si no hay nadie hablando). */
function importancia(id) {
  if (/^(gana_|muerte|explosion|inicio|tu_turno)/.test(id)) return 3;
  if (/^(disparo|duelo|emboscada|rafaga|robo|desarme|calabozo|salvado|dinamita$|recompensa|preso)/.test(id)) return 2;
  return 1;
}
const CADUCA = { 1: 1500, 2: 3500, 3: 9000 };

export function decir(id) {
  if (!activa || !id || document.hidden) return;
  const p = importancia(id);
  if (!hablando) { hablar(id); return; }
  if (p > 1 && (!espera || (!/^gana_/.test(espera.id) && p >= espera.p))) espera = { id, p, t: Date.now() };
}

async function hablar(id) {
  const mia = tanda;
  hablando = true;
  avisar(true);
  await reproducir(id);
  await new Promise((r) => setTimeout(r, 250));
  if (mia !== tanda) return;
  const e = espera; espera = null;
  if (e && (/^gana_/.test(e.id) || Date.now() - e.t < CADUCA[e.p])) return hablar(e.id);
  hablando = false;
  avisar(false);
}

async function cargar(id) {
  if (buffers.has(id)) return buffers.get(id);
  const c = getCtx();
  if (sinArchivo.has(id) || !c) return null;
  try {
    const r = await fetch(BASE + id + '.mp3');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const datos = await r.arrayBuffer();
    const b = await new Promise((ok, ko) => { const p = c.decodeAudioData(datos, ok, ko); if (p && p.catch) p.catch(ko); });
    buffers.set(id, b);
    return b;
  } catch { sinArchivo.add(id); return null; }
}

/** Precarga las voces tras el primer toque para que suenen sin retraso. */
export async function precargarVoces() {
  try {
    const cat = await (await fetch(new URL('voces.json', import.meta.url).href)).json();
    for (const id of Object.keys(cat)) { await cargar(id); await new Promise((r) => setTimeout(r, 30)); }
  } catch { /* sin catálogo: se cargan al vuelo */ }
}

async function reproducir(id) {
  const b = await cargar(id);
  if (!b) return;
  const c = getCtx();
  await new Promise((fin) => {
    let hecho = false;
    const acabar = () => { if (hecho) return; hecho = true; clearTimeout(t); fuente = null; fin(); };
    const t = setTimeout(() => { try { if (fuente) fuente.stop(); } catch { /* nada */ } acabar(); }, (b.duration + 1.5) * 1000);
    try {
      const s = c.createBufferSource();
      s.buffer = b; s.connect(c.destination); s.onended = acabar; fuente = s; s.start();
    } catch { acabar(); }
  });
}
